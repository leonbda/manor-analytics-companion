-- Execute the real update callback entirely in memory. No game files or hooks.
local function yes() return true end
local function address() return 1 end
local owner = {IsValid=yes, GetAddress=address}
local label = {ToString=function() return "Fixture" end}
local town = {ownerPawn=owner, IsValid=yes, regionName=label, regionUniqueTag=label}
local engine = {IsValid=yes, GetAddress=address, playerRef=owner, regions={town}, buildingArr={}, roads={}}
function FindFirstOf(name) if name=="RTSMultiEngineCPP" then return engine end end
local update, data
function LoopInGameThreadWithDelay(_,fn) update=fn end
os.getenv=function() return "." end
local emit=print
print=function() end
dofile("ManorAnalytics/Scripts/main.lua")
io.open=function()
    return {write=function(_,s) data=s return true end,close=yes}
end
os.rename=yes
os.remove=error
return engine,town,emit,function()
    data=nil
    update()
    return assert(data)
end
