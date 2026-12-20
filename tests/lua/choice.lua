local engine,town,emit,capture=dofile("tests/lua/fixture.lua")
function town:getStockOfGood() return 0 end
local function yes() return true end
function StaticFindObject()
    return {IsValid=yes,ForEachName=function(_,visit)
        for id,name in ipairs({"AnimalPen","VegetableGarden","Orchard","Workshop"}) do
            visit({ToString=function() return name end},id)
        end
    end}
end

local function plot(kind,extension,base,selected,fault)
    local i=#engine.buildingArr+1
    local b={Region=town,IsValid=yes,IsConstructed=yes,isBeingUpgraded=false,
        GetType=function() return kind end,artisanJob=0,Extensions={{Type=extension}},
        K2_GetActorLocation=function() return {X=i*200,Y=(i%3)*240} end}
    function b:hasUpgrade(id)
        local value=id==base or id==selected
        if id==selected and fault then
            emit(i,id,fault)
            if fault=="error" then error("synthetic failure") end
            if fault=="nil" then return nil end
            if fault=="zero" then return 0 end
            return "false"
        end
        emit(i,id,tostring(value))
        return value
    end
    engine.buildingArr[i]=b
    return b
end
plot(3,0)
plot(8,1,102)
plot(60,2,108)
plot(484,3,112)
plot(3,1,102)
plot(3,4)
plot(3,1)
for _,rule in ipairs({{1,102,27,28},{2,108,29,30,31},{3,112,32,33,34}}) do
    for j=3,#rule do plot(3,rule[1],rule[2],rule[j]) end
end
for _,fault in ipairs({"nil","zero","text","error"}) do
    plot(3,1,102,102,fault)
    plot(3,1,102,28,fault)
end
plot(3,0).Extensions={}
plot(3,0).isBeingUpgraded=true
plot(3,0).IsConstructed=function() return false end
emit(capture())
