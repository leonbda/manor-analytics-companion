local _,town,emit,capture=dofile("tests/lua/fixture.lua")
for _,mode in ipairs({"total","available"}) do
    for _,fault in ipairs({"valid","zero","missing","text","numericString","fraction","exception","recovered"}) do
        local calls={}
        local function read(id,available,reserved)
            assert(reserved==false and type(available)=="boolean")
            local key=id*2+(available and 1 or 0)
            assert(not calls[key])
            calls[key]=true
            if id==17 then return 3 end
            if id~=16 then return 0 end
            if available==(mode=="available") then
                if fault=="zero" then return 0 end
                if fault=="missing" then return nil end
                if fault=="text" then return "bad" end
                if fault=="numericString" then return "8" end
                if fault=="fraction" then return 1.5 end
                if fault=="exception" then error("synthetic read failure") end
            end
            return available and 0 or 12
        end
        local trace
        function town:getStockOfGood(id,available,reserved)
            if id~=16 or available~=(mode=="available") then return read(id,available,reserved) end
            local ok,value=pcall(read,id,available,reserved)
            trace=not ok and "exception" or type(value)
            if not ok then error(value) end
            if trace=="number" and not math.tointeger(value) then trace="fraction" end
            return value
        end
        local data=capture()
        if data:find('"status":"live"',1,true) then
            for key=0,1023 do assert(calls[key]) end
        end
        emit(mode.." "..fault.." "..trace.." "..data:gsub("%s+$",""))
    end
end
