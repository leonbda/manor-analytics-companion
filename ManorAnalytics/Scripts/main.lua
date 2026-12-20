local intervalMs = 2000
local maxResourceId = 511
local outputPath = assert(os.getenv("LOCALAPPDATA")) .. "/ManorLords/Saved/manor-analytics.json"
local previousStatus
local metricFields = {
    { "foodMonths", "supplies_food" },
    { "fuelMonths", "supplies_wood" },
    { "approval", "Approval" },
    { "order", "publicOrder" },
    { "wealth", "regionalWealth" },
}
local livestockRoles = {
    { "chickens", 9 }, { "sheep", 10 }, { "lambs", 11 }, { "oxen", 12, 234 }, { "goats", 13 },
    { "hounds", 14 }, { "horses", 15, 98 }, { "mules", 16, 306 }, { "pigs", 19 }, { "cattle", 21 }, { "calves", 22 },
}
local constructedOrBeingUpgraded = 3 -- EConstructionStage in build 26185246.
local optionalReadErrors = {}
local activeCollapses = {}
local mineWorld
local previousMines = {}
local mineCollapses = {}
local collapseSequence = 0
local collapseSession = os.time()
local calendarNonce = "v3:" .. tostring(os.time()) .. ":" .. tostring({})
local calendarSequence = 0
local previousCalendar
local pendingLoad, loadedSave

-- Capture the selected file before travel. Never reopen the slot to infer a
-- previous load: an autosave or a manual overwrite can replace it immediately.
local function loadToken()
    local instance = FindFirstOf("MLGameInstance")
    if not instance or not instance:IsValid() then return end
    local field = instance.savefileToLoad
    local slot = (type(field) == "string" and field or field:ToString()):lower():gsub("%.sav$", "")
    if slot ~= "autosave" and not slot:match("^savegame_%d+$") then return end
    local file = io.open(outputPath:gsub("manor%-analytics.json$", "SaveGames/") .. slot .. ".sav", "rb")
    if not file then return end
    local ok, token = pcall(function()
        local size = assert(file:seek("end"))
        if size < 96 then return end
        local parts = {tostring(size)}
        for _, offset in ipairs({0, math.floor(size / 2), size - 32}) do
            assert(file:seek("set", offset))
            local bytes = assert(file:read(32))
            parts[#parts+1] = bytes:gsub(".", function(c) return string.format("%02x", c:byte()) end)
        end
        return table.concat(parts, ":")
    end)
    file:close()
    if ok then return token end
end

local failedMetric = {}
local function addNumber(stats, key, value)
    if type(value) == "number" and value == value and math.abs(value) < math.huge then
        stats[#stats + 1] = string.format('"%s":%.10g', key, value)
    elseif stats.errors then
        local reason = value == failedMetric and "READ_ERROR" or value == nil and "MISSING"
            or type(value) ~= "number" and "INVALID_TYPE" or "INVALID_VALUE"
        table.insert(stats.errors, string.format('"%s":"%s"', key, reason))
    end
end

local function readMetric(region, method, ...)
    local ok, value = pcall(function(...)
        return region[method](region, ...)
    end, ...)
    if not ok and not optionalReadErrors[method] then
        optionalReadErrors[method] = true
        print("[ManorAnalytics] Optional metric " .. method .. ": " .. tostring(value) .. "\n")
    end
    if ok then return value end
end

local function collectSettlementStats(region, stats)
    local function readMetric(source, method, ...)
        local ok, value = pcall(function(...) return source[method](source, ...) end, ...)
        if not ok then return failedMetric end
        return value
    end
    local function sum(key, a, b)
        if type(a) ~= "number" then addNumber(stats, key, a)
        elseif type(b) ~= "number" then addNumber(stats, key, b)
        else addNumber(stats, key, a + b) end
    end
    addNumber(stats, "population", readMetric(region, "getNumTotalPopulation"))
    addNumber(stats, "homeless", readMetric(region, "getNumHomelessFamilies"))
    addNumber(stats, "unassigned", readMetric(region, "getNumUnassignedFamilies"))
    addNumber(stats, "assigned", readMetric(region, "getTotalNumAssignedFamilies"))
    addNumber(stats, "plotsConstructed", readMetric(region, "getNumBurgagePlots", constructedOrBeingUpgraded))
    addNumber(stats, "monthlyMigration", readMetric(region, "GetMonthlyPopChange"))
    addNumber(stats, "livestock", readMetric(region, "getTotalLivestockCount"))
    addNumber(stats, "stableCapacity", readMetric(region, "getTotalStableSpace"))
    addNumber(stats, "pastureCapacity", readMetric(region, "getTotalPastureSpace"))
    for _, animal in ipairs(livestockRoles) do
        -- The total uses EUnitRole, while the unassigned getter takes an EItemType ID.
        local key, role, item = table.unpack(animal)
        addNumber(stats, key, readMetric(region, "GetTotalLivestockCountOfType", role))
        if item then
            addNumber(stats, key .. "Unassigned", readMetric(region, "getNumUnassignedLivestockOfType", item))
        end
    end

    local livingSpace = readMetric(region, "getAvailableLivingSpace")
    local function space(key, member)
        if livingSpace == nil or livingSpace == failedMetric then return addNumber(stats, key, livingSpace) end
        local ok, value = pcall(function() return livingSpace[member] end)
        if not ok then value = failedMetric end
        addNumber(stats, key, value)
    end
    space("housing", "constructed")
    space("plotsInConstruction", "unconstructed")

    local occupied = {}
    addNumber(stats, "plotsOccupied", readMetric(region, "getNumOccupiedPlots", occupied, occupied, occupied, occupied))
    for level = 1, 4 do
        addNumber(stats, "plotsOccupied" .. level, occupied["lvl" .. level])
        addNumber(stats, "familiesLevel" .. level, readMetric(region, "getNumFamiliesOfLv", level))
        local men = readMetric(region, "getNumResidentsOfRoleAndLv", 0, level)
        local women = readMetric(region, "getNumResidentsOfRoleAndLv", 1, level)
        local sons = readMetric(region, "getNumResidentsOfRoleAndLv", 2, level)
        local daughters = readMetric(region, "getNumResidentsOfRoleAndLv", 3, level)
        sum("maleResidents" .. level, men, sons)
        sum("femaleResidents" .. level, women, daughters)
    end
end

local function jsonString(value)
    return '"' .. value:gsub('[%z\1-\31\\"]', function(character)
        if character == '"' or character == '\\' then
            return '\\' .. character
        end
        return string.format("\\u%04x", character:byte())
    end) .. '"'
end

local function setMineWorld(world)
    if world == mineWorld then return end
    mineWorld = world
    activeCollapses = {}
    previousMines = {}
    mineCollapses = {}
end

local function collectCalendar(engine)
    local clock = engine.TemporalComponent
    local year, day, elapsed = math.tointeger(clock.Year), math.tointeger(clock.day), math.tointeger(clock.daysTotal)
    if not year or year < 1 or not day or day < 1 or day > 365 or not elapsed or elapsed < 0 then return end
    local world = mineWorld .. ":" .. tostring(clock:GetAddress())
    local old = previousCalendar
    if not old or old.world ~= world or elapsed < old.elapsed then
        calendarSequence = calendarSequence + 1
        loadedSave, pendingLoad = pendingLoad, nil
        previousMines, activeCollapses, mineCollapses = {}, {}, {}
    end
    previousCalendar = { world = world, elapsed = elapsed }
    return string.format(',"calendar":{"session":%s,"year":%d,"day":%d,"elapsed":%d%s}',
        jsonString(calendarNonce .. ":" .. calendarSequence), year, day, elapsed,
        loadedSave and (',"loaded_save":' .. jsonString(loadedSave)) or "")
end

-- Build 26185246. Exclude buildings whose primary use needs no assigned workers.
local workplaces = {}
for _, id in ipairs({4, 6, 7, 14, 18, 20, 25, 26, 28, 31, 32, 33, 35, 36, 37, 42, 43, 51, 52, 59, 61, 68, 69, 72, 79, 80, 86, 89, 99, 108, 112, 116, 117, 118, 119, 122, 473, 485}) do
    workplaces[id] = true
end
local plots = { [8]=true, [60]=true, [484]=true }
local function natural(value)
    assert(type(value)=="number" and value>=0 and value<=9007199254740991)
    return assert(math.tointeger(value))
end

local function animalFields(b, kind)
    -- PloughingStation in EUpgradeType. A locked slot is distinct from an empty one.
    if kind == 69 then
        local upgraded = readMetric(b, "hasUpgrade", 11)
        if upgraded == false then return ',"plough":false' end
        assert(upgraded == true)
    end
    local info = kind == 69 and ',"plough":true' or ""
    local slots = natural(b:getMaxOxen())
    if slots == 0 then return info .. ',"animal_capacity":0' end
    -- activeOxen includes horses and mules. The oxen array can be empty during a pause.
    local assigned = natural(b.activeOxen)
    local role = readMetric(b, "getLivestockWorkerRole")
    assert(role == 12 or role == 15 or role == 16)
    return info .. string.format(',"animals":%d,"animal_capacity":%d,"animal_role":%d', assigned, slots, role)
end

-- Build 26185246: GetEntriesOfItemType dereferences a missing map entry.
-- Only query a key that this very tracker just reported with positive output.
local function numberValue(value)
    if type(value)=="number" then return value end
    return value:get()
end

local function lastDay(tracker,item,now)
    local entries = tracker:GetEntriesOfItemType(item)
    local last
    for i = #entries, 1, -1 do
        local entry = entries[i]
        if type(entries)=="table" and type(entry)=="userdata" then
            local ok, value = pcall(function() return entry:get() end)
            if ok and value then entry=value end
        end
        local day = natural(numberValue(entry.DayProduced))
        local quantity = numberValue(entry.QuantityProduced)
        assert(type(quantity)=="number" and quantity==quantity and math.abs(quantity)<math.huge)
        assert(day<=now)
        if quantity > 0 and (not last or day > last) then
            last = day
        end
    end
    if not last then
        if not optionalReadErrors.entries then
            print("[ManorAnalytics] No dated entry for " .. item .. " in " .. #entries .. " rows\n")
            optionalReadErrors.entries=true
        end
        return
    end
    return last
end

local producers = {}
for _,kind in ipairs({4,14,18,20,25,28,31,33,35,36,42,43,59,69,89,108,117,118,485}) do
    producers[kind] = true
end

-- Never probe an absent key: GetEntriesOfItemType can crash the game.
local function production(b, region, now, kind)
    local tracker = b.ProductionTrackerComponent
    assert(tracker:IsValid())
    local items = {}
    local function consider(id,amount)
        natural(id)
        assert(type(amount)=="number" and amount==amount and math.abs(amount)<math.huge)
        if id>0 and id<=511 and id~=257 and id~=261 and
            (kind or id==14 or id==145 or id==146) and amount>0 then
            items[#items+1] = id
        end
    end
    if natural(tracker:GetNumberOfGoodTypesInLog()) > 0 then
        local goods = tracker:getGoodsProducedOver(now + 1)
        if type(goods)=="table" and not goods.ForEach then
            for id,amount in pairs(goods) do consider(numberValue(id),numberValue(amount)) end
        else
            goods:ForEach(function(k,v) consider(k:get(),v:get()) end)
        end
    end
    local dates, limits = {}, {}
    for _,item in ipairs(items) do
        local last = lastDay(tracker,item,now)
        assert(last ~= nil)
        local limit = region:getProductionLimit(item,-1)
        if limit ~= -1 then limit = natural(limit) end
        if not kind then
            local info = string.format(',"last_produced":%d,"output_item":%d',last,item)
            if limit and limit >= 0 then info = info .. ',"output_limit":' .. limit end
            return info
        end
        dates[#dates+1] = string.format('"%d":%d',item,last)
        if limit and limit>=0 then limits[#limits+1]=string.format('"%d":%d',item,limit) end
    end
    if kind then return ',"production_days":{' .. table.concat(dates,",") .. '},"output_limits":{' .. table.concat(limits,",") .. '}' end
end

local function artisanRecipes(b)
    local recipes, ids = b:GetActiveRecipes(), {}
    assert(type(recipes)=="table" or type(recipes)=="userdata")
    for i=1,#recipes do ids[i]=string.format("%d",natural(numberValue(recipes[i]))) end
    return ',"recipes":[' .. table.concat(ids,",") .. ']'
end

local function buildingField(name,fn,...)
    local ok,value=pcall(fn,...)
    if ok then return value end
    return ',"' .. name .. '_error":"READ_ERROR"'
end

local function staffingFields(b)
    local count,capacity=natural(b:getNumActiveWorkerFamilies()),natural(b:getMaxWorkerFamilies())
    local paused,seasonal=b:getConstructionPaused(),b:GetIsUsingSeasonalAssignment()
    assert(capacity>0 and type(paused)=="boolean" and type(seasonal)=="boolean")
    return string.format(',"workers":%d,"capacity":%d,"paused":%s,"seasonal":%s',
        count,capacity,tostring(paused),tostring(seasonal))
end

local function artisanState(b)
    local families=b.assignedFamilyIDs
    assert(type(families)=="table" or type(families)=="userdata")
    local paused,seasonal=b:getConstructionPaused(),b:GetIsUsingSeasonalAssignment()
    assert(type(paused)=="boolean" and type(seasonal)=="boolean")
    return string.format(',"workers":%d,"paused":%s,"seasonal":%s',
        #families,tostring(paused),tostring(seasonal))
end

-- Preserve location and staff even if a tracker or production limit read fails.
local function outputFields(b,region,now,kind)
    local ok,fields = pcall(production,b,region,now,kind)
    if not ok then return ',"production_error":"READ_ERROR"' end
    return fields or ',"production_state":"empty"'
end

local previousProducers = {}
local function producerFields(b,region,tag,kind,current)
    local pos = b:K2_GetActorLocation()
    local key = string.format("%s:%d:%d",tag,math.floor(pos.X),math.floor(pos.Y))
    local fields = ',"location":' .. jsonString(key)
    local prior = previousProducers[key]
    local row = {address=b:GetAddress(),kind=kind,session=calendarSequence}
    current[key] = row
    if previousCalendar and prior and prior.address==row.address and prior.kind==kind and
        prior.session==calendarSequence and not b.onFire then
        local now = previousCalendar.elapsed
        local output = prior.output
        if not output or output.day~=now or os.time()-output.at>=10 then
            output = {day=now,at=os.time(),fields=outputFields(b,region,now,kind)}
        end
        row.output=output
        fields=fields .. output.fields
    else
        fields=fields .. ',"production_state":"waiting"'
    end
    return fields
end

local function optionalFields(name,fn,...)
    local ok,value=pcall(fn,...)
    if ok then return value or "" end
    if not optionalReadErrors[name] then
        optionalReadErrors[name]=true
        print("[ManorAnalytics] " .. name .. ": " .. tostring(value) .. "\n")
    end
    return ""
end

local function mineTasks(b, region)
    local ids, families = b.assignedFamilyIDs, region.workerFamilies
    local tasks = {}
    for i = 1, #ids do
        local id = natural(numberValue(ids[i]))
        if id and id >= 0 and id < #families then
            local family = families[id + 1]
            local workplace = family.assignedTo
            if workplace:IsValid() and workplace:GetAddress() == b:GetAddress() then
                local members = family.familyMembers
                for j = 1, #members do
                    local unit = members[j]
                    if unit:IsValid() and unit.workerFamilyID == id then
                        -- SMUnit exposes Tasks on build 26185246. Queue order is
                        -- unverified, so only report an unambiguous current type.
                        local queue = unit.Tasks
                        local task, mixed
                        for k = 1, #queue do
                            local kind = natural(numberValue(queue[k].Type))
                            if task and kind ~= task then mixed = true end
                            task = kind
                        end
                        if task and not mixed then tasks[#tasks+1] = tostring(task) end
                    end
                end
            end
        end
    end
    if #tasks > 0 then return ',"tasks":[' .. table.concat(tasks,",") .. ']' end
end

local function mineFields(b, region)
    local extra = ""
    local ok, status = pcall(function()
        local component = b.MaintenanceComponent
        if component:IsValid() then return natural(component:GetMaintenanceStatus()) end
    end)
    if ok and status and status >= 0 and status <= 3 then extra = ',"maintenance":' .. status
    else extra = ',"maintenance_error":"READ_ERROR"' end
    local read, tasks = pcall(mineTasks, b, region)
    if not read then return extra .. ',"tasks_error":"READ_ERROR"' end
    return extra .. (tasks or "")
end

local function siteLocation(b,tag)
    local pos=b:K2_GetActorLocation()
    return ',"location":' .. jsonString(string.format("%s:%d:%d",tag,math.floor(pos.X),math.floor(pos.Y)))
end

local mapEnums = {}
local function mapLabel(enum,id)
    if not mapEnums[enum] then
        local labels = {}
        mapEnums[enum] = labels
        local values = StaticFindObject("/Script/ManorLords." .. enum)
        if values and values:IsValid() then
            values:ForEachName(function(name,value)
                labels[value] = name:ToString():match("([^:]+)$"):gsub("_"," "):gsub("(%l)(%u)","%1 %2")
            end)
        end
    end
    return mapEnums[enum][id]
end

local function backyardLabel(b)
    local extensions=b.Extensions
    if extensions and #extensions==1 and extensions[1].Type==0 then return "Clutter" end
    if extensions and #extensions>0 then
        for i=1,#extensions do
            local id=math.tointeger(extensions[i].Type)
            if id and id>0 then return mapLabel("EExtensionType",id) end
        end
    end
end

local function mapPoint(p)
    return string.format("[%d,%d]",math.floor(p.X),math.floor(p.Y))
end

local function boundary(b)
    local border=b.fieldBorderPoints
    if not border or #border<3 then return "" end
    local points={}
    for i=1,#border do points[i]=mapPoint(border[i]) end
    local outline = ',"outline":['..table.concat(points,",")..']'
    local ok,yaw=pcall(function() return b:K2_GetActorRotation().Yaw end)
    if ok and type(yaw)=="number" and math.abs(yaw)<=360 then
        return outline..string.format(',"yaw":%.3f',yaw)
    end
    return outline
end

local function roadLine(road)
    if not road:IsValid() then return end
    local spline=road.Spline
    if not spline or not spline:IsValid() then return end
    local count=spline:GetNumberOfSplinePoints()
    if count<2 then return end
    local points={}
    for i=0,count-1 do
        points[i+1]=mapPoint(spline:GetLocationAtSplinePoint(i,1)) -- World
    end
    return "["..table.concat(points,",").."]"
end

-- Cache only serialized coordinates, never UE object references across ticks.
local roadCache
local function mapRoads(engine)
    local roads=engine.roads
    if not roads then return "" end
    local now=os.time()
    if roadCache and roadCache.owner==engine:GetAddress() and roadCache.count==#roads
        and now-roadCache.time<10 then return roadCache.json end
    local lines={}
    for i=1,#roads do
        local line=optionalFields("roadLine",roadLine,roads[i])
        if line~="" then lines[#lines+1]=line end
    end
    local json=',"roads":['..table.concat(lines,",")..']'
    roadCache={owner=engine:GetAddress(),count=#roads,time=now,json=json}
    return json
end

-- Completed extension and choice upgrades in Steam build 26185246.
local choices = {
    ["Animal Pen"] = {"animal",102,27,28},
    ["Vegetable Garden"] = {"vegetable",108,29,30,31},
    ["Orchard"] = {"fruit",112,32,33,34}
}
local function choiceState(state)
    return ',"choice_state":' .. jsonString(state)
end

local function missingChoice(b,label)
    local rule = choices[label]
    if not rule then return choiceState("NOT_APPLICABLE") end
    for i=2,#rule do
        local ok,value=pcall(function() return b:hasUpgrade(rule[i]) end)
        if not ok then return choiceState("READ_ERROR") end
        if value==nil then return choiceState("MISSING") end
        if type(value)~="boolean" then return choiceState("INVALID_TYPE") end
        if i==2 and not value then return choiceState("NOT_APPLICABLE") end
        if i>2 and value then return choiceState("selected") end
    end
    return ',"needs_choice":' .. jsonString(rule[1])
end

-- Additional map records never enter the staffing or production tables.
local function addMapSite(sites,b,kind,owner)
    local region=b.Region
    if not region:IsValid() or not region.ownerPawn:IsValid() or region.ownerPawn:GetAddress()~=owner then return end
    local upgrading = b.isBeingUpgraded
    local burgage = kind==3 or plots[kind]
    -- Existing plots can lose constructed status during an upgrade.
    if upgrading then
        if not burgage then return end
    elseif not b:IsConstructed() then return end
    local tag=region.regionUniqueTag:ToString()
    local label, choice = nil, ""
    -- Level 1 plots have backyards too, but are not artisan workplaces.
    if upgrading then
        label="Burgage Plot · Upgrading"
        choice=choiceState("NOT_APPLICABLE")
    elseif burgage then
        if plots[kind] and (math.tointeger(b.artisanJob) or 0)>0 then return end
        local ok,result=pcall(backyardLabel,b)
        label=ok and result or ""
        if not ok then
            choice=choiceState("READ_ERROR")
        elseif label=="" then
            choice=choiceState("NOT_TESTED")
        elseif label=="Clutter" then
            choice=',"needs_choice":"backyard"'
            label="Available Backyard"
        else
            choice=optionalFields("missingChoice",missingChoice,b,label)
        end
        local base = kind==3 and "Burgage Plot Lv1" or "Burgage Plot"
        label=label=="" and base or "Burgage Plot · " .. label
    else
        label=optionalFields("buildingLabel",mapLabel,"EBuildingType",kind)
    end
    sites[#sites+1]=string.format('{"region_id":%s,"kind":%d,"label":%s%s}',
        jsonString(tag),kind,jsonString(label),siteLocation(b,tag)..choice..optionalFields("boundary",boundary,b))
end

local function collectBuildings(engine, player)
    local owner = player:GetAddress()
    local rows, mines, events, pending = {}, {}, {}, {}
    local current = {}
    local sites = {}
    local buildings = engine.buildingArr
    local failures = 0
    local function collectOne(i)
        local b = buildings[i]
        if b:IsValid() then
            local kind = b:GetType()
            if not workplaces[kind] and kind~=75 then
                optionalFields("mapSite",addMapSite,sites,b,kind,owner)
            end
            local mine = kind == 7 or kind == 52
            local rubble = kind == 75 and (b.typeBeforeChange == 7 or b.typeBeforeChange == 52) and b:IsRubble()
            if workplaces[kind] or plots[kind] or rubble then
                local region = b.Region
                if region:IsValid() and region.ownerPawn:IsValid() and region.ownerPawn:GetAddress() == owner then
                    local tag = region.regionUniqueTag:ToString()
                    local ready = not rubble and b:IsConstructed() and not b.isBeingUpgraded
                    local key
                    if mine or rubble then
                        local pos = b:K2_GetActorLocation()
                        key = string.format("%s:%d:%d", tag, math.floor(pos.X), math.floor(pos.Y))
                        local event = activeCollapses[key]
                        if mine then
                            mines[key] = { burning = b.onFire == true, ready = ready, address=b:GetAddress(), kind=kind }
                        elseif not event and previousMines[key] and previousMines[key].ready and not previousMines[key].burning and b.onFire ~= true then
                            collapseSequence = collapseSequence + 1
                            local id = string.format("mine-%d-%d", collapseSession, collapseSequence)
                            event = {id=id, kind=b.typeBeforeChange}
                        end
                        if event and not ready then
                            pending[key] = event
                            events[#events + 1] = string.format(
                                '{"id":%s,"region_id":%s,"location":%s,"kind":%d,"phase":%s}',
                                jsonString(event.id), jsonString(tag), jsonString(key), event.kind,
                                jsonString(rubble and "rubble" or "rebuilding"))
                        end
                    end
                    if ready and plots[kind] then
                        local job = natural(b.artisanJob)
                        if job and job > 0 then
                            local info = buildingField("artisan",artisanState,b) ..
                                buildingField("recipes",artisanRecipes,b) ..
                                optionalFields("workshop",producerFields,b,region,tag,-job,current)..
                                optionalFields("boundary",boundary,b)
                            rows[#rows+1] = string.format('{"region_id":%s,"job":%d%s}', jsonString(tag), job, info)
                        end
                    elseif ready and workplaces[kind] then
                        local info = key and (',"location":' .. jsonString(key)) or ""
                        if mine then
                            info = info .. mineFields(b,region)
                            local now = previousCalendar and previousCalendar.elapsed
                            local prior = previousMines[key]
                            if now and prior and prior.ready and prior.kind==kind and prior.address==mines[key].address and not b.onFire then
                                local output = prior.output
                                if not output or output.day ~= now or os.time() - output.at >= 10 then
                                    output = {day=now, at=os.time(), fields=outputFields(b,region,now)}
                                end
                                mines[key].output = output
                                info = info .. output.fields
                            else
                                info = info .. ',"production_state":"waiting"'
                            end
                        end
                        if producers[kind] then
                            info = info .. optionalFields("facility",producerFields,b,region,tag,kind,current)
                        elseif not mine then
                            info = info .. optionalFields("location",siteLocation,b,tag)
                        end
                        if ready then info=info..optionalFields("boundary",boundary,b) end
                        info = info .. buildingField("animal",animalFields,b,kind) .. buildingField("staff",staffingFields,b)
                        rows[#rows+1] = string.format('{"region_id":%s,"kind":%d%s}', jsonString(tag), kind, info)
                    end
                end
            end
        end
    end
    for i = 1, #buildings do
        if not pcall(collectOne, i) then failures = failures + 1 end
    end
    previousProducers = current
    previousMines, activeCollapses, mineCollapses = mines, pending, events
    return ',"building_read_errors":' .. failures .. ',"buildings":[' .. table.concat(rows, ",") .. '],"map_sites":[' .. table.concat(sites,",") .. ']' ..
        optionalFields("mapRoads",mapRoads,engine)
end

-- Keep failures in the same snapshot. A missing sparse key would mean zero.
local function readStock(region,id,available,errors)
    local ok,value=pcall(function() return region:getStockOfGood(id,available,false) end)
    local reason
    if not ok then reason="READ_ERROR"
    elseif value==nil then reason="MISSING"
    elseif type(value)~="number" then reason="INVALID_TYPE"
    elseif not math.tointeger(value) or math.abs(value)>9007199254740991 then reason="INVALID_VALUE"
    else return math.tointeger(value) end
    errors[#errors+1]=jsonString((id==16 and "" or id..".")..(available and "available" or "total"))..":"..jsonString(reason)
end

local function collectRegions()
    local engine = FindFirstOf("RTSMultiEngineCPP")
    if not engine or not engine:IsValid() then
        setMineWorld(nil)
        previousCalendar = nil
        return {}
    end
    local player = engine.playerRef
    if not player:IsValid() then
        setMineWorld(nil)
        previousCalendar = nil
        return {}
    end
    setMineWorld(tostring(engine:GetAddress()) .. ":" .. tostring(player:GetAddress()))

    local result = {}
    local regions = engine.regions
    for index = 1, #regions do
        local region = regions[index]
        if region and region:IsValid() then
            local owner = region.ownerPawn
            if owner:IsValid() and owner:GetAddress() == player:GetAddress() then
                local goods = {}
                local availableGoods = {}
                local errors, timberErrors = {}, {}
                local function append(map,id,value)
                    if value==nil then map[#map+1]=string.format('"%d":null',id)
                    elseif value~=0 then map[#map+1]=string.format('"%d":%d',id,value) end
                end
                for id = 0, maxResourceId do
                    append(goods,id,readStock(region,id,false,id==16 and timberErrors or errors))
                    append(availableGoods,id,readStock(region,id,true,id==16 and timberErrors or errors))
                end
                local tag = jsonString(region.regionUniqueTag:ToString())
                local name = jsonString(region.regionName:ToString())
                local stats = {errors={}}
                for _, field in ipairs(metricFields) do
                    local ok, value = pcall(function() return region[field[2]] end)
                    if not ok then value = failedMetric end
                    addNumber(stats, field[1], value)
                end
                local hasSettlement, settled = pcall(function() return region.isSettled end)
                local settlement = ""
                if hasSettlement and type(settled) == "boolean" then
                    settlement = ',"settled":' .. tostring(settled)
                    if settled then
                        collectSettlementStats(region, stats)
                    end
                end
                if #stats.errors>0 then settlement=settlement..',"metric_errors":{'..table.concat(stats.errors,",")..'}' end
                if #timberErrors>0 then settlement=settlement..',"timber_errors":{'..table.concat(timberErrors,",")..'}' end
                if #errors>0 then settlement=settlement..',"stock_errors":{'..table.concat(errors,",")..'}' end
                result[#result + 1] = string.format(
                    '{"id":%s,"name":%s,"resources":{%s},"available_resources":{%s},"metrics":{%s}%s}',
                    tag, name, table.concat(goods, ","), table.concat(availableGoods, ","),
                    table.concat(stats, ","), settlement)
            end
        end
    end
    local hasCalendar, calendar = false, nil
    if #result > 0 then hasCalendar, calendar = pcall(collectCalendar, engine) end
    if not hasCalendar or not calendar then previousCalendar = nil end
    local ok, extra = pcall(collectBuildings, engine, player)
    if not ok then mineCollapses = {} end
    if not ok and not optionalReadErrors.buildings then
        optionalReadErrors.buildings = true
        print("[ManorAnalytics] Buildings: " .. tostring(extra) .. "\n")
    end
    if #result == 0 then previousCalendar = nil end
    return result, (hasCalendar and calendar or "") .. (ok and extra or "")
end

local function publish(status, regions, calendar)
    local data = string.format(
        '{"schema_version":2,"updated_at":"%s","status":"%s","regions":[%s],"mine_collapses":[%s]%s}\n',
        os.date("!%Y-%m-%dT%H:%M:%SZ"), status, table.concat(regions, ","),
        status == "live" and table.concat(mineCollapses, ",") or "",
        status == "live" and calendar or "")
    local temporaryPath = outputPath .. ".tmp"
    local file = assert(io.open(temporaryPath, "wb"))
    local written, writeError = file:write(data)
    local closed, closeError = file:close()
    assert(written, writeError)
    assert(closed, closeError)

    -- Windows CRT rename cannot replace an existing destination.
    local moved, moveError, code = os.rename(temporaryPath, outputPath)
    if not moved and code == 17 then -- EEXIST
        assert(os.remove(outputPath))
        moved, moveError = os.rename(temporaryPath, outputPath)
    end
    assert(moved, moveError)
end

local function logStatus(status, detail)
    if status ~= previousStatus then
        print("[ManorAnalytics] " .. status .. (detail and ": " .. detail or "") .. "\n")
        previousStatus = status
    end
end

local function update()
    local readOk, regions, calendar = pcall(collectRegions)
    local status = readOk and (#regions > 0 and "live" or "waiting") or "read_error"
    local writeOk, message = pcall(publish, status, readOk and regions or {}, calendar)
    if writeOk then
        logStatus(status, not readOk and tostring(regions) or nil)
    else
        logStatus("write_error", tostring(message))
    end
end

local function beforeTravel()
    roadCache=nil
    previousCalendar, pendingLoad, loadedSave = nil, nil, nil
    -- The game thread can stop polling for tens of seconds while loading.
    pcall(publish, "waiting", {})
    local ok, token = pcall(loadToken)
    if ok then pendingLoad = token end
    print("[ManorAnalytics] Map travel: " .. (pendingLoad and "selected save captured" or "no save token") .. "\n")
end
if RegisterLoadMapPreHook then
    local ok = pcall(RegisterLoadMapPreHook, beforeTravel)
    if not ok then print("[ManorAnalytics] Load tracking unavailable\n") end
end

print("[ManorAnalytics] Output: " .. outputPath .. "\n")
LoopInGameThreadWithDelay(intervalMs, update)


