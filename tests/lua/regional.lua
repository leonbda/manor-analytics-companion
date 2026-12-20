local _,town,emit,capture=dofile("tests/lua/fixture.lua")
town.isSettled=true
town.regionalWealth=0
town.supplies_food=1.5
local fault
function town:getStockOfGood(id,available)
    if id==6 and available and fault then error("private") end
    if id==17 and not available and fault then return "7" end
    return id==6 and 8 or 0
end
function town:getNumTotalPopulation()
    if fault then error("private") end
    return 24
end
function town:getAvailableLivingSpace()
    return {constructed=0,unconstructed=fault and "2" or 2}
end
function town:getNumResidentsOfRoleAndLv(role,level)
    if level==1 and role==fault then return "1" end
    return 3
end
for _,role in ipairs({0,1,2,3,false}) do
    fault=role
    emit((capture():gsub("%s+$","")))
end
