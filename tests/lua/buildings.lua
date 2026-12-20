local engine,town,emit,capture=dofile("tests/lua/fixture.lua")
function town:getStockOfGood() return 0 end
local function yes() return true end
local function no() return false end
local function fail() error("private fixture") end
local function site(kind,x)
    local b={Region=town, IsValid=yes, IsConstructed=yes, isBeingUpgraded=false,
        GetType=function() return kind end, GetAddress=function() return x end,
        K2_GetActorLocation=function() return {X=x,Y=-1.2} end,
        getConstructionPaused=no, GetIsUsingSeasonalAssignment=no,
        getNumActiveWorkerFamilies=function() return 1 end,
        getMaxWorkerFamilies=function() return 2 end,
        getMaxOxen=function() return 0 end}
    table.insert(engine.buildingArr,b)
    return b
end
local mill=site(20,1)
local farm=site(69,2)
farm.hasUpgrade=no
local shop=site(8,3)
shop.artisanJob=74
shop.assignedFamilyIDs={0,1}
shop.GetActiveRecipes=function() return {} end
local other=site(20,4)
other.getNumActiveWorkerFamilies=function() return 0 end
emit(capture())
mill.getNumActiveWorkerFamilies=fail
farm.hasUpgrade=yes
farm.getMaxOxen=function() return 2 end
farm.activeOxen="0"
farm.getLivestockWorkerRole=function() return 12 end
shop.GetActiveRecipes=fail
shop.getConstructionPaused=fail
local invalid=site(20,5)
invalid.GetType=fail
emit(capture())
table.remove(engine.buildingArr)
mill.getNumActiveWorkerFamilies=function() return 0 end
farm.activeOxen=0
shop.GetActiveRecipes=function() return {358} end
shop.getConstructionPaused=no
emit(capture())
