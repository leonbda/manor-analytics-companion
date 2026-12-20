local engine,town,emit,capture=dofile("tests/lua/fixture.lua")
local function yes() return true end
local function no() return false end
local function one() return 1 end
local clock={Year=1,day=101,daysTotal=100,GetAddress=one}
engine.TemporalComponent=clock
function town:getStockOfGood() return 0 end
local broken=false
function town:getProductionLimit(id)
    if broken and id==17 then error("private limit") end
    return -1
end
local function site(kind,x,item)
    local tracker={IsValid=yes,GetNumberOfGoodTypesInLog=one}
    function tracker:getGoodsProducedOver()
        return {[item]=2,[257]=10,[261]=10,[15]=0}
    end
    function tracker:GetEntriesOfItemType(id)
        assert(id==item)
        if broken and item==146 then error("private log") end
        return {{DayProduced=70,QuantityProduced=1},{DayProduced=90,QuantityProduced=0}}
    end
    local b={kind=kind,Region=town,IsValid=yes,IsConstructed=yes,isBeingUpgraded=false,
        GetType=function(self) return self.kind end,GetAddress=function() return x end,
        K2_GetActorLocation=function() return {X=x,Y=-1.2} end,
        getConstructionPaused=no,GetIsUsingSeasonalAssignment=no,getNumActiveWorkerFamilies=one,
        getMaxWorkerFamilies=one,getMaxOxen=function() return 0 end,
        MaintenanceComponent={IsValid=yes,GetMaintenanceStatus=function() return broken and "1" or 1 end},
        assignedFamilyIDs={0},ProductionTrackerComponent=tracker}
    table.insert(engine.buildingArr,b)
    return b
end
local pit=site(52,1,146)
site(18,2,17)
site(4,3,16)
local unit={IsValid=yes,workerFamilyID=0,Tasks={{Type=65}}}
town.workerFamilies={{assignedTo=pit,familyMembers={unit}}}
local function tick()
    emit(capture())
    clock.daysTotal=clock.daysTotal+1
    clock.day=clock.day+1
end
tick()
tick()
broken=true
unit.Tasks=nil
tick()
broken=false
unit.Tasks={{Type=27}}
tick()
pit.kind=75
pit.typeBeforeChange=52
pit.IsRubble=yes
tick()
pit.kind=52
pit.IsConstructed=no
tick()
pit.IsConstructed=yes
tick()
tick()
