-- Standalone, mocked engine. Never load this file as a game mod.
local function yes() return true end
local function no() return false end
local function one() return 1 end
local function four() return 4 end
local owner = {IsValid=yes,GetAddress=one}
local town = {ownerPawn=owner,IsValid=yes,regionUniqueTag={ToString=function() return "nus" end}}
local b = {Region=town, IsValid=yes, GetAddress=one, kind=52, typeBeforeChange=52,
    GetType=function(self) return self.kind end, IsRubble=function(self) return self.kind==75 end,
    IsConstructed=yes, K2_GetActorLocation=function() return {X=-1.2,Y=3.1} end,
    getNumActiveWorkerFamilies=four,getMaxWorkerFamilies=four,getConstructionPaused=no,
    GetIsUsingSeasonalAssignment=no,getMaxOxen=function() return 0 end,
    MaintenanceComponent={IsValid=yes,GetMaintenanceStatus=one},assignedFamilyIDs={0}}
local miner = {IsValid=yes,workerFamilyID=0,Tasks={{Type=65}}}
town.workerFamilies={{assignedTo=b,familyMembers={miner}}}
local engine = {IsValid=yes,GetAddress=one,playerRef=owner,regions={},buildingArr={b}}
function FindFirstOf() return engine end
os.getenv=function() return "." end
local update
local travel
function RegisterLoadMapPreHook(fn) travel=fn end
function LoopInGameThreadWithDelay(_,fn) update=fn end
dofile("ManorAnalytics/Scripts/main.lua")
local function lookup(fn,name)
    for i=1,100 do
        local k,v=debug.getupvalue(fn,i)
        if k==name then return v end
    end
    error(name)
end
local collect=lookup(lookup(update,"collectRegions"),"collectBuildings")
local function tick()
    local rows=collect(engine,owner)
    return table.concat(lookup(collect,"mineCollapses"),","), rows
end
local event,rows=tick()
assert(event=="" and rows:find('"maintenance":1') and rows:find('"tasks":[65]',1,true))
miner.Tasks={{Type=27},{Type={get=function() return 27 end}}}
event,rows=tick()
assert(rows:find('"tasks":[27]',1,true))
for _,queue in ipairs({{},{{Type=27},{Type=65}}}) do
    miner.Tasks=queue
    event,rows=tick()
    assert(not rows:find('"tasks'))
end
for _,queue in ipairs({false,{{Type=27},{}},{{Type=-1}}}) do
    miner.Tasks=queue
    event,rows=tick()
    assert(rows:find('"tasks_error":"READ_ERROR"',1,true) and not rows:find('"tasks"'))
    assert(rows:find('"maintenance":1'))
end
miner.Tasks={{Type=65}}
b.kind=75
event=tick()
assert(event:find('"location":"nus:-2:3"',1,true) and event:find('"phase":"rubble"'))
assert(tick()==event)
b.kind=52
b.IsConstructed=no
assert(tick()==event:gsub("rubble","rebuilding"))
b.IsConstructed=yes
b.MaintenanceComponent=nil
b.assignedFamilyIDs=nil
event,rows=tick()
assert(event=="" and rows:find('"workers":4') and not rows:find('"tasks"'))
b.onFire=true
tick()
b.kind=75
assert(tick()=="")
print("Mine export passed")

local outputFields = lookup(collect,"outputFields")
local production = lookup(outputFields,"production")
local calls = 0
local key, qty = 146, 0
local tracker = {IsValid=yes,GetNumberOfGoodTypesInLog=one}
b.ProductionTrackerComponent=tracker
town.getProductionLimit=function() return 600 end
tracker.getGoodsProducedOver=function()
    return {ForEach=function(_,fn)
        fn({get=function() return key end},{get=function() return qty end})
    end}
end
tracker.GetEntriesOfItemType=function(_,item)
    calls=calls+1
    assert(item==key and item~=14 and qty>0)
    return {{DayProduced=92,QuantityProduced=2},{DayProduced=20,QuantityProduced=1}}
end
assert(production(b,town,100)==nil and calls==0)
qty=3
assert(production(b,town,100)==',"last_produced":92,"output_item":146,"output_limit":600')
key=145
assert(production(b,town,100):find('"output_item":145') and calls==2)
key=999
assert(production(b,town,100)==nil and calls==2)
tracker.getGoodsProducedOver=function() return {[146]=3} end
key=146
assert(production(b,town,100):find('"output_item":146') and calls==3)
tracker.getGoodsProducedOver=function() return {[{get=function() return 146 end}]={get=function() return 3 end}} end
assert(production(b,town,100):find('"output_item":146') and calls==4)
print("Production guard passed")

tracker.getGoodsProducedOver=function() return {[323]=2,[261]=4,[14]=0} end
key=323
assert(production(b,town,100,-74)==',"production_days":{"323":92},"output_limits":{"323":600}' and calls==5)
b.kind=8
b.artisanJob=74
b.assignedFamilyIDs={0,1}
b.GetActiveRecipes=function() return {358} end
b.onFire=false
event,rows=tick()
assert(rows:find('"recipes":[358]',1,true) and rows:find('"workers":2') and rows:find('"location":"nus:-2:3"',1,true))
print("Workshop export passed")
assert(rows:find('"map_sites":[]',1,true))
function StaticFindObject(enum)
    return {IsValid=yes,ForEachName=function(_,fn)
        for id,name in pairs({[2]="AnimalPen",[8]="VegetableGarden",[12]="Orchard"}) do
            fn({ToString=function() return enum..":"..name end},id)
        end
        fn({ToString=function() return enum..":ChickenCoop" end},9)
    end}
end
b.artisanJob=0
b.Extensions={{Type=9}}
event,rows=tick()
assert(rows:find('"buildings":[]',1,true) and rows:find('Burgage Plot · Chicken Coop',1,true))
local function checkChoice(rule)
    b.Extensions={{Type=rule[1]}}
    local upgrades={}
    b.hasUpgrade=function(_,id) return upgrades[id]==true end
    event,rows=tick()
    assert(not rows:find("needs_choice"))
    upgrades[rule[2]]=true
    event,rows=tick()
    assert(rows:find('"needs_choice":"'..rule[3]..'"',1,true))
    assert(rows:find('"buildings":[]',1,true))
    for j=4,#rule do
        upgrades[rule[j]]=true
        event,rows=tick()
        assert(not rows:find("needs_choice"))
        upgrades[rule[j]]=nil
    end
end
for _,kind in ipairs({3,8,60,484}) do
    b.kind=kind
    checkChoice({2,102,"animal",27,28})
    checkChoice({8,108,"vegetable",29,30,31})
    checkChoice({12,112,"fruit",32,33,34})
end
b.kind=3
b.Extensions={{Type=0}}
b.fieldBorderPoints={{X=-1,Y=0},{X=5,Y=4},{X=6,Y=7}}
engine.GetAddress=one
engine.roads={{IsValid=yes,Spline={IsValid=yes,GetNumberOfSplinePoints=function() return 2 end,
    GetLocationAtSplinePoint=function(_,i,space)
        assert(space==1)
        return {X=i,Y=i+1}
    end}}}
event,rows=tick()
assert(rows:find('"needs_choice":"backyard"',1,true))
assert(rows:find('"outline":[[-1,0],[5,4],[6,7]]',1,true))
assert(rows:find('"roads":[[[0,1],[1,2]]]',1,true))
b.isBeingUpgraded=true
b.IsConstructed=no
event,rows=tick()
assert(not rows:find("needs_choice"))
assert(rows:find("Burgage Plot · Upgrading",1,true) and rows:find('"outline"',1,true))
assert(rows:find('"choice_state":"NOT_APPLICABLE"',1,true))
b.kind=8
b.artisanJob=29
b.IsConstructed=yes
event,rows=tick()
assert(rows:find("Upgrading") and rows:find('"buildings":[]',1,true))
b.kind=9
event,rows=tick()
assert(rows:find('"map_sites":[]',1,true))
b.kind=3
b.artisanJob=0
b.IsConstructed=no
b.isBeingUpgraded=false
event,rows=tick()
assert(rows:find('"map_sites":[]',1,true))
b.IsConstructed=yes
b.fieldBorderPoints=nil
engine.roads=nil
b.Extensions={}
event,rows=tick()
assert(rows:find('"label":"Burgage Plot Lv1"',1,true) and not rows:find("needs_choice"))
b.kind=68
event,rows=tick()
assert(rows:find('"location":"nus:-2:3"',1,true) and rows:find('"map_sites":[]',1,true))
b.kind=9
event,rows=tick()
assert(rows:find('"label":"Chicken Coop"',1,true))
town.ownerPawn={IsValid=yes,GetAddress=four}
event,rows=tick()
assert(rows:find('"map_sites":[]',1,true))
print("Map export passed")

local calendar=lookup(lookup(update,"collectRegions"),"collectCalendar")
lookup(lookup(update,"collectRegions"),"setMineWorld")("test")
engine.TemporalComponent={Year=1,day=10,daysTotal=10,GetAddress=one}
local slot="saveGame_0"
function FindFirstOf(name)
    assert(name=="MLGameInstance")
    return {IsValid=yes,savefileToLoad={ToString=function() return slot end}}
end
local bytes=string.rep("A",32)..string.rep("B",32)..string.rep("C",32)..string.rep("D",32)
io.open=function(path,mode)
    assert(path=="./ManorLords/Saved/SaveGames/savegame_0.sav" and mode=="rb")
    local pos
    return {seek=function(_,whence,n) pos=n or #bytes; return pos end,
        read=function(_,n) return bytes:sub(pos+1,pos+n) end,close=yes}
end
travel()
local first=calendar(engine)
local expected=table.concat({"128",string.rep("41",32),string.rep("43",32),string.rep("44",32)},":")
assert(first:find(expected,1,true))
bytes=string.rep("X",128)
assert(calendar(engine)==first)
travel()
local second=calendar(engine)
assert(second~=first and second:find(string.rep("58",32),1,true))
slot=""
travel()
assert(not calendar(engine):find("loaded_save"))
print("Save selection and overwrite passed")

-- Loading the same save again can reuse both location and actor address.
town.ownerPawn=owner
tracker.GetEntriesOfItemType=function() return {{DayProduced=9,QuantityProduced=1}} end
for _,kind in ipairs({8,52}) do
    b.kind=kind
    b.artisanJob=74
    tracker.getGoodsProducedOver=function() return {[kind==52 and 146 or 323]=2} end
    for load=1,2 do
        travel()
        calendar(engine)
        event,rows=tick()
        assert(rows:find('"production_state":"waiting"',1,true))
        assert(not rows:find("production_days") and not rows:find("last_produced"))
        event,rows=tick()
        assert(not rows:find("production_state"))
        assert(rows:find(kind==52 and '"last_produced":9' or '"production_days":{"323":9}',1,true))
    end
end
print("Production warm-up and reload passed")
