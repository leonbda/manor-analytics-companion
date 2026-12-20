{
  const region = (id, name, settled, resources = {}, metrics = {}) =>
    ({ id, name, settled, resources, metrics });
  const a = region("town-a", "Oakford", true, { 17: 115, 30: 216, 323: 18, 351: 7 }, { foodMonths: 6, wealth: 31202 });
  const b = region("town-b", "Millbank", false, {}, { approval: 50, order: 100, foodMonths: 0 });
  const c = region("town-c", "Redhill", false);
  const historyPoints = Array.from({ length: 365 }, (_, index) => {
    const date = new Date(Date.UTC(2001, 0, index + 1));
    return {
      year: 12, month: date.getUTCMonth() + 1, day: index + 1,
      stock: 25 + Math.round(15 * Math.sin(index / 12)) + index % 8,
      produced: index % 13 === 0 ? 6 : 0, consumed: index % 4 === 0 ? 4 : 0,
      ...(index >= 39 && {
        internalImport: index % 3 === 0 ? 2 : 0, externalImport: index % 4 === 0 ? 3 : 0,
        internalExport: index % 5 === 0 ? 4 : 0, externalExport: index % 6 === 0 ? 5 : 0
      })
    };
  });
  const started = Date.now();
  let sample = 0;
  let extendedHistory = false;
  const wealthPoints = [
    { year: 11, month: 8, day: 238, wealth: 8210, source: "Save" },
    { year: 12, month: 12, day: 351, wealth: 12957, source: "Save" },
    { year: 13, month: 6, day: 169, wealth: 11809, source: "Save" },
    { year: 15, month: 8, day: 236, wealth: 30456, source: "Save" },
    { year: 15, month: 9, day: 248, wealth: 31202, source: "Live" }
  ];
  const olderStock = historyPoints.map(point => ({ ...point, year: 8 }));
  const respond = (regions, mineCollapses, buildings, session="test", campaign=session) => {
    const snapshot = {
      calendar:{session}, campaign,
      schema_version: regions.some(r => r.available_resources) ? 2 : 1, status: "live", regions,
      mine_collapses: mineCollapses,
      buildings,
      updated_at: new Date(started + sample++ * 10).toISOString()
    };
    window.fetch = async url => ({
      ok: true,
      json: async () => {
        if (!url.startsWith("/api/history?")) return snapshot;
        const metric = new URLSearchParams(url.split("?")[1]).get("metric");
        const values = metric === "approval" ? [71, 72, 76, 75] :
          metric === "monthlyMigration" ? [-2, -1, 0, 0] : [1, 2, 2, 3];
        if (metric && metric !== "wealth") return { points: values.map((value, i) =>
          ({ year: 15, day: 245 + i, [metric]: value, source: "Live" })) };
        const points = url.includes("metric=wealth") ? wealthPoints : extendedHistory ? [...olderStock, ...historyPoints] : historyPoints;
        return { name: "Test save", points };
      }
    });
  };

  (async () => {
    const check = (condition, desc) => { if (!condition) throw Error(desc); };
    const towns = () => [...document.querySelectorAll("thead .town")].map(town => town.firstChild.textContent);
    const changed = () => [...document.querySelectorAll("[data-changed]")];
    if (location.hash==="#switch") {
      respond([a],[],[],"one","A");
      await poll();
      const beforePause = updated;
      const resume = window.fetch;
      window.fetch = async () => ({ok:true,json:async()=>({
        status:"live", updated_at:new Date(Date.now()-snapshotTimeout-10000).toISOString(),
        calendar:{session:"expired"}, campaign:"B", regions:[]
      })});
      await poll();
      check(!fresh && status.dataset.state==="Export paused" && updated===beforePause &&
        liveRegions[0]===a, "Expired export must pause updates and preserve the last town");
      window.fetch = resume;
      await poll();
      check(fresh && status.dataset.state==="Live" && liveRegions[0]===a,
        "An unchanged fresh snapshot must restore live status");
      const wealth = () => overview.querySelector('.value[data-metric="wealth"][data-town="0"]');
      const late = [];
      window.fetch = (url,options) => new Promise(resolve=>late.push({url,options,resolve}));
      const workshop = openWorkshop({dataset:{town:0,job:"22"}});
      respond([a],[],[],"next","A");
      await poll();
      check(!shopDialog.open && late[0].options.signal.aborted && late[0].url.includes("session=one"),
        "Reloading the same campaign must cancel its workshop request");
      late[0].resolve({ok:true,json:async()=>({shops:[]})});
      await workshop;
      search.value = "regional wealth";
      search.dispatchEvent(new Event("input"));
      wealth().click();
      lowerInput.value = "8000";
      document.querySelector("#alert-form").requestSubmit();
      window.fetch = (url,options) => new Promise(resolve=>late.push({url,options,resolve}));
      wealth().click();
      const old = historyRequest;
      respond([{...a,metrics:{wealth:1}}],[],[],"two","B");
      await poll();
      check(old.signal.aborted && !editor.open && !changed().length && !wealth().hasAttribute("data-alert"),"Switch must reset graph, thresholds and comparisons");
      wealth().click();
      check(lowerInput.value === "", "Regional threshold leaked to B");
      check(late[1].url.includes("session=next"),"History request must identify its session");
      late[1].resolve({ok:true,json:async()=>({name:"old",points:[]})});
      await Promise.resolve();
      await Promise.resolve();
      check(historyData?.name !== "old","Late response replaced B's chart");
      respond([a],[],[],"three","A");
      await poll();
      check(!editor.open,"Returning to A must close B");
      wealth().click();
      check(lowerInput.value==="8000","Return to A must recover its own rule");
      await Promise.resolve();
      await Promise.resolve();
      document.documentElement.dataset.liveFixture="pass";
      return;
    }
    if (location.hash==="#chains") {
      views[2].click();
      const chains=document.querySelector("#chains");
      check(!chains.hidden && locator.hidden && document.querySelector("main").hidden,"Chains view");
      const destination=[...chains.querySelectorAll("g")].find(g=>g.textContent.includes("Millbank"));
      const mines=[...chains.querySelectorAll("g.mine-branch")];
      check(mines.length===3 && mines.every(m=>!m.getClientRects().length),"Mines initially hidden");
      destination.dispatchEvent(new MouseEvent("click",{bubbles:true}));
      check(chains.querySelector("#flow-note").textContent.includes("Three salt mines"),"Mine details");
      check(mines.every(m=>m.getBoundingClientRect().right<=innerWidth && m.getClientRects().length),"Visible mines");
      mines[1].dispatchEvent(new MouseEvent("click",{bubbles:true}));
      check(chains.querySelector("#flow-note").textContent.includes("90"),"Second mine durability");
      destination.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter"}));
      check(mines.every(m=>!m.getClientRects().length),"Collapse mines");
      destination.dispatchEvent(new MouseEvent("click",{bubbles:true}));
      views[1].click();
      check(chains.hidden && !locator.hidden,"Return to map");
      views[2].click();
      document.documentElement.dataset.liveFixture="pass";
      return;
    }
    if (location.hash==="#choices" || location.hash==="#choice-map") {
      respond([a,{...b,settled:true}],[],[]);
      await poll();
      const plots = ["animal","animal","fruit","vegetable","backyard"].map((needs_choice,i)=>({
        region_id:a.id,kind:8,label:"Burgage Plot · "+(["Animal Pen","Animal Pen","Orchard","Vegetable Garden","Available Backyard"][i]),
        yaw:i*15,outline:[[i*150-25,i*100-20],[i*150+30,i*100-20],[i*150+30,i*100+36],[i*150-25,i*100+36]],
        location:a.id+":"+i*150+":"+i*100,needs_choice
      }));
      readSites({...mapData,map_sites:plots,roads:[[[-50,35],[0,40],[300,240],[650,460]]]});
      renderBuildings();
      const animal=()=>buildingTable.querySelector('[data-choice="animal"]');
      check(animal()?.getClientRects().length && animal()?.textContent==="2" && buildingTable.querySelectorAll("[data-choice]").length===4,"Grouped choices");
      check([...buildingTable.querySelectorAll("[data-choice]")].every(button =>
        button.closest("td").nextElementSibling?.innerHTML===""),"No placeholder in towns without a choice alert");
      buildingTable.querySelector('[data-choice="backyard"]').click();
      check(plot.querySelector(".streets") && plot.querySelector(".parcels.focused") &&
        plot.querySelector(".picked").ariaLabel.includes("Available Backyard"),"Locate free backyard");
      const initial=plot.querySelector(".streets").getAttribute("transform");
      more.click();
      check(plot.querySelector(".streets").getAttribute("transform")!==initial,"Zoom geometry");
      showRoads.click();
      check(!plot.querySelector(".streets") && plot.querySelector(".parcels"),"Hide roads");
      showPlots.click();
      check(plot.querySelector(".plan-shell") && !plot.querySelector(".parcels"),"Independent plans");
      fitSites();
      showLabels.click();
      check(getComputedStyle(plot.querySelector(".site:not(.match) span")).display==="none" &&
        getComputedStyle(plot.querySelector(".match span")).display!=="none","Keep alert label");
      showLabels.click();
      showPlans.click();
      check(!plot.querySelector(".map-geometry") && !plot.querySelector(".drawn"),"Restore pins");
      showPlans.click();
      showPlots.click();
      showRoads.click();
      views[0].click();
      animal().click();
      check(!locator.hidden && plot.querySelectorAll(".match").length===2,"Locate both pens");
      readSites({...mapData,map_sites:plots.slice(1)});
      check(plot.querySelectorAll(".match").length===1,"Choice update");
      choiceFilter.click();
      check(choiceFilter.hidden && !plot.querySelector(".match"),"Clear choice");
      readSites({...mapData,map_sites:plots});
      views[0].click();
      buildingTable.querySelector('[data-choice="vegetable"]').click();
      const neighbors = [...plot.querySelectorAll(".site:not(.match)")];
      check(plot.querySelectorAll(".match").length===1 && neighbors.length===4 &&
        neighbors.every(pin=>!pin.classList.contains("faded")) &&
        neighbors.some(pin=>getComputedStyle(pin.firstChild).visibility==="visible"),"Single alert retains surrounding labels");
      if(location.hash==="#choices") views[0].click();
      document.documentElement.dataset.liveFixture="pass";
      return;
    }
    if (location.hash==="#locator") {
      const sample = (kind,pos,region_id=a.id)=>({kind,region_id,workers:2,capacity:3,location:region_id+":"+pos});
      respond([a,b],[],[sample(33,"12:3"),sample(33,"12:3",b.id),sample(18,"5:9"),sample(18,"1:2"),sample(6,"bad")]);
      await poll();
      views[1].click();
      check(mapTown.children.length===1 && mapRegion===a.id,"Hide uninhabited holdings even with map records");
      readSites({...mapData,map_sites:[{...sample(115,"100:100"),label:"Wooden Bridge"}]});
      check(sites.length===3 && locator.querySelector("#coverage").textContent.startsWith("3 of 4 "),"Exclude bridge segments");
      const keyEvent = (type,code)=>document.activeElement.dispatchEvent(new KeyboardEvent(type,{code,bubbles:true}));
      const tap = code=>{ keyEvent("keydown",code); keyEvent("keyup",code); };
      check(document.activeElement===plot,"Pan ready on open");
      tap("KeyW"); tap("KeyD");
      check(dx<0 && dy>0 && !panKeys.size,"Pan up and right");
      tap("KeyS"); tap("KeyA");
      check(Math.abs(dx)+Math.abs(dy)<.001,"Pan back");
      fit.click();
      querySite.focus();
      tap("KeyW");
      check(dx===0 && dy===0,"Typing does not pan");
      querySite.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true}));
      check(document.activeElement===plot,"Return to pan after search");
      keyEvent("keydown","KeyW"); keyEvent("keydown","KeyA");
      check(panKeys.size===2,"Diagonal movement");
      window.dispatchEvent(new Event("blur"));
      check(!panKeys.size && panFrame==null,"Stop panning on window switch");
      querySite.value="weaver";
      querySite.dispatchEvent(new Event("input"));
      check(plot.children.length===3 && plot.querySelector(".picked")?.textContent==="Weaver’s Workshop (1)","Map search");
      plot.querySelector('[aria-label="Sawpit"]').click();
      check(plot.querySelectorAll(".match").length===2,"Select same type");
      const [saw,weaver]=typeList.querySelectorAll("input");
      check(saw.checked && saw.parentElement.lastChild.textContent==="2" && !weaver.checked,"Sync marker and count");
      check(getComputedStyle(plot.querySelector(".faded span")).display==="none","Hide faded labels");
      weaver.parentElement.dispatchEvent(new PointerEvent("pointerenter"));
      check(plot.querySelectorAll(".match").length===3 && !weaver.checked,"Preview without selection");
      weaver.parentElement.dispatchEvent(new PointerEvent("pointerleave"));
      check(plot.querySelectorAll(".match").length===2,"Restore selection");
      weaver.click();
      togglePanel.click();
      check(!typeList.offsetWidth && plot.querySelectorAll(".match").length===3,"Collapse with multiple types");
      togglePanel.click();
      clearPanel.click();
      check(!plot.querySelector(".match,.faded") && !saw.checked && !weaver.checked,"Clear types");
      saw.click();
      const first=selectedLocation;
      locator.querySelector("#next-site").click();
      check(first!==selectedLocation,"Cycle sites");
      check([...plot.querySelectorAll(".match")].every(el=>el.textContent==="Sawpit (2)" &&
        getComputedStyle(el).backgroundColor===getComputedStyle(plot.querySelector(".picked")).backgroundColor),"Matching labels and color");
      readSites({...mapData,regions:[{...a,settled_day:40},{...b,settled:true,settled_day:10}]});
      check(mapTown.children.length===2 && mapRegion===a.id,"Add newly settled town without switching");
      check(mapTown.firstChild.value===b.id,"Oldest settlement first");
      mapTown.firstChild.click();
      check(mapTown.firstChild.getAttribute("aria-pressed")==="true","Mark selected town");
      check(document.activeElement===plot,"Pan ready after selecting a region");
      check(plot.children.length===1 && !plot.querySelector(".match"),"Switch region");
      readSites({...mapData,regions:[a,b]});
      check(mapRegion===a.id && mapTown.children.length===1,"Fall back to settled town");
      readSites({...mapData,regions:[b,c]});
      check(!mapTown.children.length && !mapRegion && !plot.children.length,"Clear map without settlements");
      readSites({calendar:{session:"new"},regions:[region("other","New Town",true)],
        map_sites:[{region_id:"other",kind:8,label:"Burgage Plot",location:"other:9:8"}]});
      check(mapRegion==="other" && !querySite.value && plot.children.length===1 && plot.textContent==="Burgage Plot","New game");
      await poll();
      plot.querySelector('[aria-label="Sawpit"]').click();
      fit.click();
      views[0].click();
      check(locator.hidden && !document.querySelector("main").hidden,"Return to overview");
      readSites({...mapData,regions:[{...b,settled:true,settlement_seen_at:20},{...a,settled_day:3},{...c,settled:true,settlement_seen_at:10}]});
      check([...mapTown.children].map(t=>t.value).join()=== [a.id,c.id,b.id].join(),"First seen order after known dates");
      views[1].click();
      document.documentElement.dataset.liveFixture="pass";
      return;
    }
    if (location.hash.startsWith("#production")) {
      const sample = kind => ({kind,region_id:a.id,workers:1,capacity:2,paused:false,seasonal:false});
      const rows = [...productionKinds].map(sample);
      rows.push(sample(32),{...sample(18),paused:true},sample(52));
      const diagnose = location.hash==="#production-alert";
      if (diagnose) Object.assign(rows.at(-1),{idle_days:53,item:146,location:a.id+":3:4",output_source:"live",
        live_output:{days:53,item:146,limit:600}});
      respond([{...a,resources:{16:18,17:11,146:diagnose?410:612,1:30,299:4,5:50,33:66}}],[],rows);
      await poll();
      const defaultFetch = window.fetch;
      window.fetch = async url => {
        if (!url.startsWith("/api/workshops?")) return defaultFetch(url);
        const query = new URLSearchParams(url.split("?")[1]);
        const kind = Number(query.get("kind"));
        check(query.get("region")===a.id && !query.has("job"), "Building request uses kind");
        const products = kind===52 ? [146] : kind===18 ? [17] : [5,33];
        const shops = rows.filter(b=>b.kind===kind).map((b,i)=>({
          families:b.workers,oxen:kind===18 ? 1 : null,first:6000,last:6729-i,
          state:b.paused ? "Paused" : null, inventory:{146:4,16:6,299:2},
          recipes:products.map(output=>({output,inputs:({17:[16],5:[1],33:[299]})[output]??[],reserve:{16:15}})),
          output:Array.from({length:10},(_,j)=>[2+i+j*2,products[j%products.length],i+1])
        }));
        if (kind===52) {
          shops.forEach((s,i)=>Object.assign(s,{key:i?"3:4":"1:2",liveOutput:{days:diagnose&&i?53:0,item:146,limit:600},
            diagnostics:{crew:i?["Ulrich","Barbara","Jorg"]:["Ernst","Katherina","Cristoff"],
              durability:{6:154,17:202},deliveries:[]},
            events:[{day:6793,event:"Tracking started · Staffed · 1/2 · Deep Mine"}]}));
          if (diagnose) Object.assign(shops[1],{last:6680,output:[[51,146,1]],inventory:{},staffedSince:6794,maintenance:"Pending",
            diagnostics:{crew:["Ulrich","Barbara","Jorg"],tasks:[65,22,0],durability:{6:-2,17:242},deliveries:[{name:"Ulrich",item:6}]},
            evidence:{span:51,tools:[102,114],planks:[198,208],stock:[410,450],item:146,produced:103},
            events:[{day:6794,event:"Staffed · 1/2 · Deep Mine"},{day:6793,event:"Tracking started · Paused · 1/2 · Deep Mine"}]});
        }
        return {ok:true,json:async()=>({day:6792,elapsed:6731,shops,limits:{146:600,17:200}})};
      };
      check(!buildingTable.querySelector('[data-kind="32"]') && productionKinds.size===21,"Skip charcoal");
      const open = async (kind,source) => {
        buildingTable.querySelector(`[data-kind="${kind}"][data-source="${source}"]`).click();
        await Promise.resolve(); await Promise.resolve();
        check(shopDialog.open && shopList.textContent.includes(workplaces[kind]),"Building popup");
        check(shopSummary.scrollWidth<=shopSummary.clientWidth+1 && shopList.scrollWidth<=shopList.clientWidth+1,"Production fits");
      };
      await open(18,"paused");
      check(shopList.textContent.includes("Oxen") && shopList.textContent.includes("Paused") &&
        shopSummary.textContent.includes("Timber") && shopSummary.textContent.includes("15"),"Sawpit input and crew");
      shopDialog.close();
      await open(20,"active");
      check(shopList.textContent.includes("Rye Flour") && shopList.textContent.includes("Wheat Flour") &&
        shopCaption.textContent.includes("−1d"),"Mill products and dates");
      shopDialog.close();
      await open(52,diagnose?"alert":"active");
      if (diagnose) {
        const panel = shopList.querySelector(".mine-panel.current");
        check(buildingTable.textContent.includes("53d") && !buildingTable.textContent.includes("53d ·") && panel.textContent.includes("53 days ago"),"Live days without a source label");
        rows.at(-1).live_output.days=0;
        delete rows.at(-1).idle_days;
        await poll();
        check(panel.textContent.includes("output today") && !buildingTable.textContent.includes("53d"),"Live recovery without a save");
        rows.at(-1).live_output.days=53;
        rows.at(-1).idle_days=53;
        await poll();
        check(panel.open && panel.textContent.includes("Mining 1/3") && panel.textContent.includes("Maintenance · Pending") &&
          panel.textContent.includes("Staffed since") && panel.textContent.includes("Ulrich, Barbara") && panel.textContent.includes("103 Clay") &&
          panel.textContent.includes("fetch Tools") && panel.querySelectorAll("li").length===2,"Select correct mine by location");
        panel.querySelector("summary").click();
        check(!panel.open,"Close diagnostics");
        panel.querySelector("summary").click();
      } else check(shopSummary.textContent.includes("Limit reached") && shopSummary.querySelector(".output-stock").textContent==="612" &&
        shopList.querySelector(".on-site").textContent==="4" && shopList.querySelector(".share").textContent==="33%","Mine output and limit");
      if (!diagnose && location.hash!=="#production-mine") {
        shopDialog.close();
        await open(location.hash==="#production-mill" ? 20 : 18,"active");
      }
      document.documentElement.dataset.liveFixture="pass";
      return;
    }
    if (location.hash.startsWith("#workshop")) {
      const town = {...a,resources:{296:56},workshop_alerts:[{job:22,days:21,source:"live"}]};
      const shops = [18,17,16,21].map((days,i) => {
        const recipes = [{id:325,output:325,inputs:[141],reserve:{}},{id:327,output:327,inputs:[296],reserve:{296:100}}];
        const output = [[days,325,2],[24,327,1],[24,325,1],[90,325,6]];
        for(let age=33+i;age<365;age+=6+i) output.push([age,age%3 ? 325 : 327,1+age%4]);
        return {key:i+":2",recipes:i%2 ? recipes.reverse() : recipes,output,inventory:{296:i%2 ? 2 : 0},first:5200,
          last:6731-days,families:1,built:2500+i};
      });
      respond([town,{...b,settled:true}],[],shops.map((s,i) => ({region_id:a.id, job:22,location:a.id+":"+s.key,live_output:{item:325,days:i===3?21:1}})));
      await poll();
      const fetchFixture = window.fetch;
      window.fetch = async url => url.startsWith("/api/workshops?") ?
        {ok:true,json:async () => ({day:6792,elapsed:6731,shops,limits:{}})} : fetchFixture(url);
      if (location.hash === "#workshop-light") setTheme("light");
      buildingSearch.value = "brew";
      buildingSearch.dispatchEvent(new Event("input"));
      const open = async source => {
        buildingTable.querySelector(`[data-source="${source}"]`).click();
        await Promise.resolve(); await Promise.resolve();
        check(shopDialog.open && shopList.querySelectorAll("article").length === 4,"Open all breweries");
        check(shopList.textContent.includes("Live · 21d"),"Live workshop output");
        check(shopList.querySelectorAll(".shop-bar").length === 120 && shopList.querySelector("strong").textContent === "4 produced","Daily range");
        check(shopList.querySelectorAll(".shop-bar[data-bin='5'] span").length === 8,"Stacked products");
        check(shopSummary.querySelectorAll(".missing").length === 1 && shopSummary.querySelectorAll(".limited").length === 1 &&
          !shopList.querySelector(".town-stock"),"Stock and reserves only once");
        check([...shopSummary.querySelectorAll(".output-count")].map(el=>el.textContent).join() === "12,4" &&
          [...shopList.querySelectorAll("article:nth-child(2) .output-count")].map(el=>el.textContent).join() === "1,3" &&
          [...shopList.querySelectorAll(".share")].every(el=>el.textContent==="25%"),"Totals and product shares by priority");
      };
      await open("count");
      check(getComputedStyle(shopList.querySelector(".share")).textAlign === "right","Align percentages under Share");
      const originalShop = shops[0];
      const priorOutputs = shops.map(s => s.output);
      shops.forEach(s => s.output = []);
      renderWorkshops();
      check([...shopList.querySelectorAll(".share")].every(el=>el.textContent==="—"),"No percentage for zero regional production");
      shops.forEach((s,i) => s.output = priorOutputs[i]);
      shops[0] = {...originalShop,output:[[1,325,6]]};
      renderWorkshops();
      check([...shopList.querySelectorAll("article:first-child .share")].map(el=>el.textContent).join() === "40%,0%", "Per-product denominator");
      shops[0] = {...originalShop,recipes:[...originalShop.recipes,originalShop.recipes[0]],output:[[2,325,3]]};
      renderWorkshops();
      check(shopList.querySelectorAll("article:first-child .output-count").length===2,"Shared product counted once");
      shops[0] = {...originalShop, first:6726, last:6730, output:[[5,323,1],[1,323,3]],
        recipes:[{id:358, output:323, inputs:[30,145], reserve:{30:50}}]};
      renderWorkshops();
      check(shopList.querySelectorAll("article:first-child .unknown").length === 24 &&
        shopList.querySelector("article:first-child table").textContent.includes("Salt"),"Short history and two inputs");
      check(getComputedStyle(shopList.querySelector("tbody tr:nth-child(2) td:nth-child(2)")).textAlign === "right","Align stock for additional inputs");
      shops[0] = originalShop;
      document.querySelector("#shop-close").click();
      check(!shopDialog.open && buildingSearch.value==="brew","Return to filtered workshops");
      const recent = shops[3];
      shops[3] = {...recent,last:6731-42,output:[[42,325,2]]};
      buildingTable.querySelector('[data-source="alert"]').click();
      await Promise.resolve(); await Promise.resolve();
      check(shopView.span===90,"Idle shop opens at last output despite productive peers");
      shopDialog.close();
      shops[3] = recent;
      await open("alert");
      shopControls.querySelector("[data-span='90']").click();
      check(shopList.querySelectorAll(".shop-bar").length === 360,"90 days");
      const ninety = shopSummary.textContent;
      shopControls.querySelector("[data-span='365']").click();
      check(shopList.querySelectorAll(".shop-bar").length === 48 && ninety !== shopSummary.textContent,"12 periods with recalculated totals");
      if (location.hash === "#workshop-light") shopControls.querySelector("[data-span='30']").click();
      shopList.querySelector(".shop-bar[data-bin='5']").dispatchEvent(new Event("pointerover",{bubbles:true}));
      check(shopList.querySelectorAll(".selected").length === 4,"Synchronised date");
      check(shopList.scrollWidth <= shopList.clientWidth,"Workshop panel fits");
      check(shopSummary.scrollHeight <= shopSummary.clientHeight + 1 && shopSummary.scrollWidth <= shopSummary.clientWidth,
        "Shared table fits");
      const lastRow = shopList.lastElementChild;
      check(lastRow.querySelector(".shop-info").getBoundingClientRect().right <=
        lastRow.querySelector(".shop-chart").getBoundingClientRect().left, "Workshop details left of chart");
      check(shopList.scrollHeight <= shopList.clientHeight + 1 && lastRow.getBoundingClientRect().bottom <=
        shopList.getBoundingClientRect().bottom + 1, "Four complete workshops visible without scrolling " +
        [shopList.scrollHeight,shopList.clientHeight,lastRow.getBoundingClientRect().bottom,shopList.getBoundingClientRect().bottom].join("/"));
      if (location.hash === "#workshop-five") {
        shops.push({...shops[0],built:5000});
        shopControls.querySelector("[data-span='30']").click();
        const top = shopControls.getBoundingClientRect().top;
        shopList.scrollTop = shopList.scrollHeight;
        check(shopList.scrollTop > 0 && shopControls.getBoundingClientRect().top === top &&
          shopList.lastElementChild.getBoundingClientRect().bottom <= shopList.getBoundingClientRect().bottom + 1,
          "Scroll to fifth workshop with fixed controls");
      }
      document.documentElement.dataset.liveFixture="pass";
      return;
    }
    if (location.hash === "#settlement-order") {
      const destination = { ...b, settled: true, settled_day: 1990 };
      const oakford = { ...a, settled_day: 0 };
      const village = region("town-d", "Haven", true, {}, { wealth: 3208 });
      village.settled_day = 3733;
      const newTown = { ...c, name: "Westmere", resources: { 17: 20 } };
      const laterTown = { ...c, id: "town-e", settled: true, settlement_seen_at: 20 };
      respond([laterTown, { ...newTown, settled: true, settlement_seen_at: 10 }, village, oakford, destination]);
      await poll();
      check(towns().join() === "Oakford,Millbank,Haven,Westmere,Redhill", "Unsaved settlements should follow first observation");
      respond([newTown, village, destination, oakford]);
      await poll();
      check(towns().join() === "Oakford,Millbank,Haven,Westmere", "Dated settlements should precede an unsettled region with stock");
      const planks = index => overview.querySelector(`.value[data-metric="planks"][data-town="${index}"]`);
      planks(3).focus();
      respond([{ ...newTown, settled: true, settled_day: 5846 }, { ...destination, settled_day: undefined }, oakford, village]);
      await poll();
      check(document.activeElement.dataset.town === "2" && document.activeElement.textContent === "20",
        "Focus should follow a region when its column moves");
      respond([{ ...newTown, settled: true, settled_day: 5846 }, destination, oakford, village]);
      await poll();
      check(towns().join() === "Oakford,Millbank,Haven,Westmere", "The new settlement should stay last when the export starts with it");
      check(document.activeElement.dataset.town === "3" && planks(0).textContent === "115" && planks(3).textContent === "20",
        "Focus and regional values should follow their region");
      planks(3).click();
      check(editor.open && editor.textContent.includes("Westmere"), "Clicking the last column should open the new settlement's details");
      finishEdit();
      document.documentElement.dataset.liveFixture = "pass";
      return;
    }
    if (location.hash==="#collapse-detail") {
      const event = {id:"collapse",region_id:a.id,kind:52,location:a.id+":-69:-60",phase:"rubble",
        crew:["Ulrich","Barbara","Jorg"],savedDay:6791,item:146,events:[{day:6792,event:"Collapsed"}]};
      respond([a],[event],[]);
      await poll();
      const open = () => buildingTable.querySelector('[data-source="collapse"]').click();
      open();
      check(shopList.textContent.includes("Collapsed") && shopCaption.textContent.includes("-69, -60"),"Mine location");
      shopDialog.close();
      event.phase="rebuilding";
      event.events.unshift({day:6793,event:"Rebuilding"});
      respond([a],[event],[]);
      await poll();
      open();
      check(shopList.textContent.includes("Ulrich") && shopList.textContent.includes("Rebuilding") &&
        shopList.querySelectorAll("li").length===2,"Repair in progress");
      document.documentElement.dataset.liveFixture="pass";
      return;
    }
    if (location.hash.startsWith("#buildings")) {
      const towns = [a, {...b, settled:true}, {...c, name:"Haven", settled:true}, region("d","Westmere",true)];
      const sample = (town, kind, workers, capacity=3) => ({region_id:town.id, kind, workers, capacity, paused:false, seasonal:false});
      const rows = [sample(a,4,3),sample(a,4,0),sample(a,4,1),{...sample(c,86,0),seasonal:true},
        {...sample(b,112,0,1),paused:true},{region_id:c.id,job:29},{...sample(a,52,4,4),idle_days:33,item:146}];
      rows.slice(0,3).forEach((row,i)=>row.location=a.id+":"+i+":2");
      rows.push(...Array.from({length:3}, () => ({region_id:a.id,job:74})));
      const idleFish = [{job:74,days:20,minimum:true},{job:74,days:1420,source:"live"},{job:74,days:19}];
      towns[0] = {...a,workshop_alerts:idleFish};
      if (location.hash === "#buildings-five") towns.push(region("e","Redhill",true));
      const table = document.querySelector("#buildings");
      const [issues, list] = table.tBodies;
      const renewable = [14,31,36,59,69].map(kind => ({...sample(a,kind,1,4),idle_days:46,output_source:"live"}));
      if (location.hash === "#buildings-stock") {
        const farms = [39,39,39,38,37].map(idle_days => ({...sample(a,31,3),idle_days,item:351,output_source:"live"}));
        const wood = [4,89].map(kind => ({...sample(a,kind,1),idle_days:43,item:kind===4?16:216,output_source:"live"}));
        const fish = {region_id:a.id,job:74,recipes:[358]};
        const jobs = [fish,{...fish},{region_id:a.id,job:10},{region_id:a.id,job:10}];
        const showStock = async (stock,second=358) => {
          jobs[1].recipes = [second];
          respond([{...a,resources:{30:25,16:100,216:100},available_resources:stock,
            workshop_alerts:[{job:74,days:142,source:"live"},{job:74,days:137},{job:10,days:21,source:"live"}]},
            ...towns.slice(1)],[],[...wood,...jobs,...farms,renewable.at(-1)]);
          await poll();
        };
        await showStock({30:1,145:1});
        check(issues.textContent.includes("142d") && issues.querySelectorAll("[data-kind]").length===2,"Empty wood and available fish");
        await showStock({32:1,145:1},357);
        check(issues.textContent.includes("142d"),"An eel recipe can run");
        await showStock({32:1,145:1},999);
        check(issues.textContent.includes("142d"),"Unknown recipe preserves alerts");
        columnAlerts.timber = {lower:10};
        await showStock({16:10,216:20,30:5});
        check(issues.querySelector('[data-kind="4"]') && !issues.querySelector('[data-kind="89"]') &&
          !issues.textContent.includes("142d"),"Timber threshold and missing salt");
        delete columnAlerts.timber;
        await showStock({16:87,216:389,145:143});
        check(!issues.textContent.includes("Livestock Farm") &&
          list.querySelector('.shop-count[data-kind="31"]')?.textContent === "5 (3/3) (3/3) (3/3) (3/3) (3/3)", "Seasonal feed pauses keep all five farms accessible");
        check(issues.rows[1].cells[0].textContent==="Tailor · No output" && issues.textContent.includes("21d") && issues.rows.length===2 &&
          list.textContent.includes("No inputs · 142d, 137d\u00a0Save") && list.textContent.includes("43d") &&
          list.querySelector('[data-kind="69"]'),"Keep Tailor and move stocked pauses to building links");
        document.documentElement.dataset.liveFixture="pass";
        return;
      }
      respond(towns,[],renewable);
      await poll();
      for (const row of renewable) {
        check(!issues.textContent.includes("46d") && list.querySelector(`.shop-count[data-kind="${row.kind}"]`),
          "Natural resource pauses keep production links " + row.kind);
        check(buildingAlert({...row,workers:0}) === "vacant" && !buildingAlert({...row,output_source:"save"}),
          "Keep staffing alerts only " + row.kind);
      }
      respond(towns,[{id:"mine",region_id:b.id}],rows);
      await poll();
      const fishCell = () => [...issues.rows].find(r => r.cells[0].textContent.startsWith("Fishmonger"))?.cells[1];
      check(fishCell()?.textContent === "2/31420d≥20d Save" && issues.textContent.includes("33d · Save") &&
        fishCell().parentElement.cells[0].textContent === "Fishmonger · No output", "Only saved durations are marked in mixed rows");
      towns[0] = {...a,workshop_alerts:[idleFish[0]]};
      await poll();
      check(fishCell()?.textContent === "1/3≥20d" && fishCell().parentElement.cells[0].textContent === "Fishmonger · No output (Save)",
        "Saved-only workshops label the row once");
      towns[0] = a;
      await poll();
      check(!fishCell(), "New save clears workshop alerts");
      towns[0] = {...a,workshop_alerts:idleFish};
      await poll();
      check(!table.hidden && issues.textContent.includes("Mine collapsed") && !overview.querySelector(".mine-alert"), "Collapse on right");
      check(issues.querySelectorAll(".vacant").length===1 && !issues.textContent.includes("Pack Station") &&
        list.querySelector("[data-fold=paused]") && issues.querySelector(".idle"), "Separate planned pauses");
      check(list.textContent.includes("3 (0/3) (1/3) (3/3)") && !issues.textContent.includes("Forester"),"Staffing and seasons");
      issues.querySelector(".vacant").click();
      check(!locator.hidden && selectedLocation===rows[1].location && plot.querySelector(".picked"),"Locate vacant building");
      views[0].click();
      check(table.getBoundingClientRect().right <= innerWidth && table.offsetTop===overview.offsetTop, "Side-by-side fit");
      const input = table.querySelector("input");
      table.querySelector("[data-fold=job]").click();
      input.value = "butch";
      input.dispatchEvent(new Event("input"));
      check(list.textContent.includes("Butcher") && !list.textContent.includes("Sawpit") && search.value==="" && !issues.hidden,"Independent search");
      input.value = "mine";
      input.dispatchEvent(new Event("input"));
      check(list.textContent.includes("Mining Pit") && list.textContent.includes("Deep Mine"), "Find both mine levels");
      input.value = "logging";
      input.dispatchEvent(new Event("input"));
      check(list.textContent.includes("3 (0/3) (1/3) (3/3)"), "Individual buildings in search");
      if (location.hash !== "#buildings-five") {
        input.value = "";
        input.dispatchEvent(new Event("input"));
        table.querySelector("[data-fold=job]").click();
        respond(towns,[],[sample(b,52,0,4)]);
        await poll();
        check(!issues.textContent.includes("collapsed") && issues.textContent.includes("(0/4)"),"Repaired mine");
        respond(towns,[],[sample(b,52,1,4)]);
        await poll();
        check(issues.hidden,"Staffed mine clears");
        respond(towns,[],[sample(b,42,0,4)]);
        await poll();
        input.value = "stone gatherer";
        input.dispatchEvent(new Event("input"));
        check(list.rows[1].cells[0].textContent === "Stone Gatherer Camp" &&
          issues.rows[1].cells[0].textContent === "Stone Gatherer Camp" &&
          issues.rows[1].cells[2].textContent === "(0/4)", "Stone Gatherer Camp in search and alerts");
        input.value = "";
        input.dispatchEvent(new Event("input"));
        const pit = sample(b,122,0,2);
        respond(towns,[],[pit,{...pit,workers:1}]);
        await poll();
        input.value = "stone lined";
        input.dispatchEvent(new Event("input"));
        check(issues.rows[1]?.cells[0].textContent === "Stone Lined Pit" &&
          issues.rows[1].cells[2].textContent === "(0/2)" &&
          list.rows[1].cells[2].textContent === "2 (0/2) (1/2)", "Only the empty Stone Lined Pit alerts");
        if (location.hash === "#buildings-pit") {
          document.documentElement.dataset.liveFixture="pass";
          return;
        }
        respond(towns,[],[{...pit,workers:1},{...pit,paused:true},{...pit,seasonal:true}]);
        await poll();
        check(issues.hidden, "Staffing clears the pit alert, paused and seasonal pits stay quiet");
        input.value = "";
        input.dispatchEvent(new Event("input"));
        const yard = sample(c,119,0,5);
        respond(towns,[],[yard]);
        await poll();
        const yardAlert = () => [...issues.rows].find(r => r.cells[0].textContent.startsWith("Construction Yard"));
        check(yardAlert()?.cells[3].textContent === "(0/5)", "Empty Construction Yard in Haven");
        input.value = "construction yard";
        input.dispatchEvent(new Event("input"));
        respond(towns,[],[{...yard, workers:1}]);
        await poll();
        check(issues.hidden && list.rows[1].cells[0].textContent === "Construction Yard" &&
          list.rows[1].cells[3].textContent === "1 (1/5)", "First family clears yard alert during search");
        respond(towns,[],[{...yard, seasonal:true}]);
        await poll();
        check(issues.hidden, "Seasonal yard stays quiet");
        respond(towns,[],[{...yard, paused:true}]);
        await poll();
        check(issues.hidden && list.textContent.includes("Paused buildings") && list.textContent.includes("1 (0/5)"), "Only manual pause");
        input.value = "";
        input.dispatchEvent(new Event("input"));
        const animals = (b, n, cap=2) => ({...b, animals:n, animal_capacity:cap, animal_role:12});
        const farm = {...sample(c,69,0,8), seasonal:true, plough:false};
        const saw = animals(sample(b,18,1,1),0,1);
        const camps = [animals(sample(a,4,2),2),animals(sample(a,4,2),1)];
        respond(towns,[],[farm,saw,...camps,{...animals(sample(a,112,0,1),2),paused:true},
          animals(sample(a,119,0,5),0), animals({...sample(b,69,0,8), seasonal:true, plough:true},0)]);
        await poll();
        check(issues.querySelectorAll(".issue").length===3 && issues.querySelector(".upgrade") &&
          issues.querySelector(".animal") && issues.querySelectorAll(".vacant").length===1, "One alert per building, off-season lock");
        check(list.textContent.includes("2 (2/3 1/2) (2/3 2/2)") && list.textContent.includes("1 (0/1 2/2)"), "Animal pairs and paused assignments");
        const minima = name => [...list.rows].find(r => r.cells[0].textContent === name).querySelectorAll(".row-min");
        check(minima("Logging Camp").length === 1 && minima("Logging Camp")[0].matches(".animals") &&
          minima("Logging Camp")[0].textContent === "1/2", "Only the lowest animal ratio determines this rank");
        check(minima("Farmhouse").length === 1 && minima("Farmhouse")[0].textContent === "🔒" &&
          !minima("Pack Station").length && !issues.querySelector(".row-min"), "Ignore paused and off-season slots, retain lock");
        check(minima("Construction Yard").length === 2, "Equal family and animal minima");
        check(list.textContent.indexOf("Sawpit") < list.textContent.indexOf("Logging Camp"), "Empty animal slot sorts first");
        check(!list.textContent.includes("Butcher") && !list.querySelector("[data-fold=job]"), "Inactive workshops start hidden");
        list.querySelector("[data-fold=inactive]").click();
        check(list.textContent.includes("Butcher") && !JSON.parse(localStorage.getItem(storageKey)).buildingFolds.includes("inactive"), "Persist section state");
        list.querySelector("[data-fold=inactive]").click();
        respond(towns,[],[{...farm,plough:true,workers:1,animals:1,animal_capacity:2},{...saw,animals:1}]);
        await poll();
        check(issues.hidden, "Partly staffed and supplied buildings stay quiet");
        check(!minima("Sawpit").length, "No highlight when fully staffed");
        rows.push(sample(a,68,1,6),sample(a,68,6,6),sample(b,68,6,6),sample(c,68,1,6),sample(c,68,2,6));
        rows.push(farm,saw,{...saw},...camps.map(x=>({...x,region_id:b.id})));
        rows.push(yard);
        if (location.hash === "#buildings-light") setTheme("light");
        respond(towns,[{id:"mine",region_id:b.id}],rows);
        await poll();
        const animal = issues.querySelector(".animals.missing");
        const granaries = minima("Large Granary");
        check(granaries.length === 2 && [...granaries].every((el,i) =>
          el.textContent === "1/6" && el.closest("td").cellIndex === 1 + i*2 &&
          getComputedStyle(el).borderTopWidth === "0px"), "Highlight all tied minima without borders");
        const left = getComputedStyle(overview.querySelector(".value[data-alert]"));
        const frames = issues.querySelectorAll(".issue.animal");
        check(frames.length === 2 && frames[0].parentElement === frames[1].parentElement &&
          frames[0].getBoundingClientRect().right <= frames[1].getBoundingClientRect().left ||
          (frames.length === 2 && frames[0].parentElement === frames[1].parentElement &&
          frames[0].getBoundingClientRect().bottom <= frames[1].getBoundingClientRect().top),
          "Each sawpit has a separate frame");
        for (const frame of issues.querySelectorAll(".issue")) {
          const right = getComputedStyle(frame);
          check(["border", "borderRadius", "backgroundColor", "minHeight"].every(key => left[key] === right[key]),
            "Building and resource alert frames match");
        }
        const style = getComputedStyle(animal);
        check(style.textDecorationLine === "none" &&
          parseFloat(style.fontSize) < parseFloat(getComputedStyle(animal.parentElement).fontSize),
          "Animal ratios should be slightly smaller without link styling");
      }
      document.documentElement.dataset.liveFixture="pass";
      return;
    }
    if (location.hash === "#mine") {
      const event = { id: "visual-1", region_id: b.id };
      respond([a, { ...b, settled: true }, { ...c, settled: true }], [event]);
      await poll();
      check(overview.querySelector('[data-dismiss-mine="1"]'), "Mine notice should be under Millbank");
      document.documentElement.dataset.liveFixture = "pass";
      return;
    }
    respond([a, b, c]);
    await poll();
    check(towns().join() === "Oakford", "Empty unsettled regions should be hidden, including default stats");
    check(changed().length === 0, "First snapshot should not highlight all values");
    const key = new KeyboardEvent("keydown", { key: "f", bubbles: true, cancelable: true });
    document.body.dispatchEvent(key);
    check(!key.defaultPrevented && document.activeElement !== search && search.value === "" && search.tabIndex === -1,
      "Typing outside search should leave the query and focus alone");
    const filter = query => {
      search.value = query;
      search.dispatchEvent(new Event("input", { bubbles: true }));
    };
    const number = (id, town = 0) => overview.querySelector('[data-metric="' + id + '"][data-town="' + town + '"] .number')?.textContent;
    if (location.hash === "#regions" || location.hash === "#region-chart") {
      respond([{ ...a, resources: {} }, { ...b, settled: true }, region("d", "Haven", true), region("e", "Westmere", true)]);
      await poll();
      filter("sm");
      overview.querySelector('.metric[data-metric="smokedFish"]').click();
      check(!regionPicker.hidden && historyPanel.hidden && [...regionLinks.children].map(button => button.textContent).join() ===
        "Oakford,Millbank,Haven,Westmere", "Shared popup should offer the visible towns in column order");
      lowerInput.value = "42";
      regionLinks.firstElementChild.click();
      await Promise.resolve();
      await Promise.resolve();
      check(editor.open && regionPicker.hidden && selection.name === "Oakford" && historyData.items[0] === 323 &&
        historyPlot.querySelectorAll(".history-point").length === 7 && lowerInput.value === "",
        "Selecting a town should open its Smoked Fish chart and its own alert");
      if (location.hash === "#regions") {
        document.querySelector("#close").click();
        check(!editor.open && document.activeElement.dataset.town === "0" && search.value === "sm",
          "Closing the chart should return directly to the filtered table");
        overview.querySelector('.metric[data-metric="smokedFish"]').click();
        check(lowerInput.value === "", "Switching should not save a draft shared alert");
      }
      document.documentElement.dataset.liveFixture = "pass";
      return;
    }
    if (!location.hash || location.hash === "#wealth" || location.hash === "#wealth-short" || location.hash === "#multiyear") {
      filter("regional wealth");
      overview.querySelector('.value[data-metric="wealth"][data-town="0"]').click();
      await Promise.resolve();
      await Promise.resolve();
      const range = value => historyFooter.querySelector(`[data-chart-range="${value}"]`).click();
      const markers = () => [...historyPlot.querySelectorAll(".history-point")];
      check(editor.open && !dailySummary.hidden && historyControls.hidden, "Regional Wealth should open its own chart and summary");
      check(dailyCurrent.textContent === "31,202" && dailyFirst.textContent === "8,210" &&
        dailyChange.textContent === "+22,992" && markers().length === 5 && historySource.textContent.includes("Year 11"),
        "All Time should show the true first and latest wealth samples and net change");
      lowerInput.value = "12000";
      range(1095);
      check(markers().length === 4 && dailyFirst.textContent === "12,957" && dailyChange.textContent === "+18,245",
        "Past 3 Years should use elapsed game days even with sparse wealth samples");
      markers().at(-1).focus();
      check(historyDetail.textContent.includes("31,202 · Live") && lowerInput.value === "12000",
        "Hoverable wealth records should identify their source and preserve alarm edits");
      range(7);
      check(markers().length === 1 && dailyChange.textContent === "—", "A single recorded day cannot establish a change");
      range(location.hash === "#wealth-short" ? 1095 : 0);
      if (location.hash.startsWith("#wealth")) {
        document.documentElement.dataset.liveFixture = "pass";
        return;
      }
      finishEdit();
      if (location.hash === "#multiyear") {
        extendedHistory = true;
        filter("planks");
        overview.querySelector('.value[data-metric="planks"][data-town="0"]').click();
        await Promise.resolve();
        await Promise.resolve();
        range(1095);
        check(markers().filter(point => !point.classList.contains("missing")).length === 12 &&
          markers().some(point => point.classList.contains("missing")), "The longer resource range should show missing months");
        range(0);
        check(markers().filter(point => !point.classList.contains("missing")).length === 24 &&
          historySource.textContent.includes("Year 8"), "All Time should also show resource records older than three years");
        for (const unit of ["month","year"]) {
          resolution.value=unit;
          resolution.dispatchEvent(new Event("change"));
          const count=markers().filter(point=>!point.classList.contains("missing")).length;
          check(unit==="month" ? count===24 : count>=2 && count<24,"Calendar grouping "+unit);
        }
        document.documentElement.dataset.liveFixture = "pass";
        return;
      }
      filter("");
    }
    check(stockMode.disabled && stockMode.value === "total" && stockMode.selectedOptions[0].text === "Total Goods Stored",
      "Legacy snapshots should be labelled Total Goods Stored");
    check(sound.getAttribute("aria-pressed") === "true" && document.querySelector("#test-sound").offsetWidth,
      "Sound should default to on with a separate test button");
    sound.click();
    check(sound.getAttribute("aria-pressed") === "false" && JSON.parse(localStorage.getItem(storageKey)).soundEnabled === false,
      "Muting alerts should be remembered");
    sound.click();
    overview.querySelector('[data-expand="food"]').click();
    check(overview.querySelectorAll("tr.child").length === 25, "Food should include every item in the 0.8.117 HUD");
    check(number("fish") === "216" && number("smokedFish") === "18", "Carp and Smoked Fish should use distinct stock IDs");
    check(number("cheese") === "0", "Mapped food absent from a snapshot should show zero");
    overview.querySelector('[data-expand="food"]').click();
    check(number("food") === "234", "Food total should sum only its mapped ingredients");
    const categorySizes = { construction: 8, food: 25, materials: 27, commodities: 9, equipment: 11 };
    for (const [category, size] of Object.entries(categorySizes)) {
      check(materialGroups[category].length === size, "Incorrect HUD item count: " + category);
      check(materialGroups[category].every(([id]) => Number.isInteger(stockIds[id])), "Missing stock ID in " + category);
    }
    filter("feed");
    check(number("animalFeed") === "7", "Animal Feed should use its live stock ID");
    filter("");
    const pulse = liveDot.getAnimations()[0];
    await poll();
    check(liveDot.getAnimations()[0] === pulse, "Repeated snapshot must not pulse again");
    respond([{ ...a, resources: { ...a.resources, 17: 116 } }, { ...b, resources: { 16: 4 } }, { ...c, settled: true }]);
    await poll();
    check(towns().join() === "Oakford,Millbank,Redhill", "Stock or becoming settled should reveal a region");
    check(changed().map(cell => cell.dataset.metric).join() === "planks,construction", "Changed stock and its category total should highlight");
    check(reducedMotion.matches ? liveDot.getAnimations().length === 0 : liveDot.getAnimations().some(animation => animation !== pulse),
      "Fresh snapshots should pulse only when motion is enabled");
    if (location.hash === "#food") {
      filter("smoked fish");
    } else if (location.hash !== "#review") {
      respond([a, b, c]);
      await poll();
      check(towns().join() === "Oakford", "Unsettled regions should be hidden again when empty");
      const destination = {
        ...b, settled: true, resources: { 145: 22, 3: 100, 9: 4 },
        available_resources: { 145: 16, 3: 100, 9: 4 },
        metrics: {
          ...b.metrics, unassigned: 19, assigned: 37, housing: 0, plotsConstructed: 40,
          plotsOccupied: 40, plotsOccupied1: 38, plotsOccupied2: 2, plotsOccupied3: 0, plotsOccupied4: 0, population: 168,
          familiesLevel1: 53, maleResidents1: 106, femaleResidents1: 53,
          familiesLevel2: 3, maleResidents2: 6, femaleResidents2: 3,
          approval: 75, monthlyMigration: 0, livestock: 63, stableCapacity: 11, pastureCapacity: 0,
          oxen: 3, oxenUnassigned: 1, horses: 4, horsesUnassigned: 0, mules: 1, mulesUnassigned: 0,
          sheep: 0, lambs: 0, cattle: 0, calves: 0, goats: 8, pigs: 38, chickens: 9
        }
      };
      respond([{
        ...a, available_resources: a.resources, metrics: { ...a.metrics, housing: 3, plotsInConstruction: 1 }
      }, destination, { ...c, available_resources: {} }]);
      await poll();
      check(!stockMode.disabled && stockMode.value === "available" && stockMode.selectedOptions[0].text === "Surplus Goods",
        "Surplus Goods should be the default when exported");
      check(number("materials", 1) === "120", "Category total should use available stock");
      filter("salt");
      check(number("salt", 1) === "16", "Millbank should show 16 available Salt");
      const selectStock = value => {
        stockMode.value = value;
        stockMode.dispatchEvent(new Event("change"));
      };
      selectStock("total");
      check(number("salt", 1) === "22", "Total stock should show 22 Salt");
      check(changed().length === 0, "Switching stock modes should not flash stock changes");
      filter("");
      check(number("materials", 1) === "126", "Category total should use total stock when selected");
      selectStock("available");
      filter("salt");
      check(number("salt", 1) === "16", "Switching back should restore available Salt");
      filter("");
      const topRows = [...overview.querySelectorAll('tr[data-section="overview"] .metric')].slice(0, 4)
        .map(row => row.textContent);
      check(topRows.join("|") === "Unassigned Families|Assigned Families|Available Living Space|Livestock", "Top rows should use the HUD order and names");
      check(number("unassigned", 1) === "19" && number("assigned", 1) === "37", "Family totals should have distinct rows");
      check(number("housing") === "3 (+1)" && number("housing", 1) === "0", "Only positive construction should be shown beside available housing");
      overview.querySelector('[data-expand="unassigned"]').click();
      check(overview.querySelector(".metric-note")?.textContent.includes("construction"), "Unassigned Families should show its own description");
      overview.querySelector('[data-expand="unassigned"]').click();
      overview.querySelector('[data-expand="assigned"]').click();
      check(overview.querySelector(".metric-note")?.textContent.includes("workplace"), "Assigned Families should show its own description");
      overview.querySelector('[data-expand="assigned"]').click();
      overview.querySelector('[data-expand="housing"]').click();
      check(number("population", 1) === "168" && number("plotsConstructed", 1) === "40", "Housing should expand into housing and population counts");
      check(number("plotsOccupied", 1) === "40 · I 38 / II 2 / III 0 / IV 0", "Occupied plots should show the HUD breakdown in one cell");
      check(number("familiesLevel1", 1) === "53 · 106 M / 53 F" && number("monthlyMigration", 1) === "+0", "Family detail and migration should show the HUD counts");
      overview.querySelector('[data-expand="livestock"]').click();
      check(number("livestock", 1) === "63" && number("oxen", 1) === "3 (1)", "Stable animals should display total and unassigned counts together");
      check(number("stableSpace", 1) === "8/11" && number("pastureSpace", 1) === "0/0" && number("backyardAnimals", 1) === "55", "Livestock should show stable, pasture and backyard counts");
      overview.querySelector('[data-expand="livestock"]').click();
      filter("oxen");
      check(number("oxen", 1) === "3 (1)" && number("oxenUnassigned", 1) === "1", "Search should find livestock counts in a collapsed category");
      overview.querySelector('button.value[data-metric="oxen"][data-town="1"]').click();
      await Promise.resolve();
      await Promise.resolve();
      check(editor.open && !dailySummary.hidden && historyControls.hidden && dailyCurrent.textContent === "3" &&
        dailyChange.textContent === "+2" && historyPlot.querySelectorAll(".history-point").length === 4,
        "Oxen should show daily counts and a regional alert");
      if (location.hash === "#oxen") {
        document.documentElement.dataset.liveFixture = "pass";
        return;
      }
      editor.close();
      if (!location.hash || location.hash === "#approval") {
        check(dailyMetrics.size === 50, "Expected 50 individual daily charts");
        for (const id of location.hash ? ["approval"] : dailyMetrics) {
          if (id === "wealth") continue;
          filter(metrics.get(id).label);
          overview.querySelector(`.value[data-metric="${id}"][data-town="1"]`).click();
          await Promise.resolve();
          await Promise.resolve();
          check(editor.open && !historyPanel.hidden && !dailySummary.hidden && chartMode === id &&
            historyPlot.querySelectorAll(".history-point").length === 4, "Missing regional chart for " + id);
          if (id === "approval") {
            check(dailyCurrent.textContent === "75%" && dailyChange.textContent === "+4 pp" &&
              historyPlot.querySelector(".history-value").textContent === "71%", "Incorrect approval units");
            if (location.hash) {
              document.documentElement.dataset.liveFixture = "pass";
              return;
            }
          }
          if (id === "monthlyMigration") check(dailyFirst.textContent === "-2" && dailyLast.textContent === "+0",
            "Migration should preserve signs and zero");
          editor.close();
        }
        filter("approval");
        overview.querySelector('.metric[data-metric="approval"]').click();
        check(editor.open && historyPanel.hidden, "Shared approval alert should have no chart");
        editor.close();
      }
      filter("");
      if (!location.hash || location.hash === "#families") {
        const previousPins = pins;
        pins = new Set([...pins,"housing"]);
        columnAlerts.housing = {lower:4};
        render();
        const diamonds = [...overview.querySelectorAll('.metric[data-metric="housing"] .indicator')];
        check(diamonds.length===3 && diamonds.every(d =>
          d.getBoundingClientRect().right + 6 <= d.closest("th").nextElementSibling.querySelector(".value").getBoundingClientRect().left
        ), "Housing alert marker must clear the first value in all three sections");
        if (!location.hash) {
          pins = previousPins;
          delete columnAlerts.housing;
          render();
        }
      }
      if (location.hash === "#livestock") {
        overview.querySelector('[data-expand="housing"]').click();
        overview.querySelector('[data-expand="livestock"]').click();
      }
      if (!location.hash || location.hash.startsWith("#chart")) {
        overview.querySelector('[data-section="pinned"] .value[data-metric="planks"][data-town="0"]').click();
        await Promise.resolve();
        await Promise.resolve();
        const points = () => historyPlot.querySelectorAll(".history-point");
        const visibleValues = () => [...historyPlot.querySelectorAll(".history-value:not([hidden])")];
        const totals = () => [...historySummary.querySelectorAll("dd")].map(output => output.textContent);
        const selectRange = days => historyFooter.querySelector(`[data-chart-range="${days}"]`).click();
        check(editor.open && !historySummary.hidden && points().length === 7 && historyPlot.querySelector("canvas"),
          "Clicking a regional resource value should open the seven-day line chart beside its alarm");
        check(totals()[0] === "115", "Region Stock should use live total stock");
        lowerInput.value = "15";
        selectRange(30);
        check(points().length === 30 && historySource.textContent.includes("30 days"), "Past 30 Days should plot all thirty daily points");
        const valueBounds = visibleValues().map(label => label.getBoundingClientRect());
        check(valueBounds.every((rect, index) => !index || valueBounds[index - 1].right <= rect.left),
          "Daily values should stay readable without overlapping");
        const last30 = historyPoints.slice(-30);
        const produced = last30.reduce((sum, point) => sum + point.produced, 0);
        const consumed = last30.reduce((sum, point) => sum + point.consumed, 0);
        check(totals().slice(1).join() === [produced, consumed, produced - consumed].join(),
          "Production, consumption and balance totals should use the selected window");
        selectRange(365);
        check(points().length === 12 && historySource.textContent.includes("365 days"),
          "Past 12 Months should use twelve groups across all available daily points");
        check(visibleValues().length === 12 && visibleValues().at(-1).textContent === format.format(historyPoints.at(-1).stock),
          "Each monthly stock point should show its value, including the latest one");
        historyControls.querySelector('[data-chart-mode="balance"]').click();
        check(historyDetail.textContent === "Production − Consumption" && historyPlot.querySelector(".history-point.negative"),
          "Balance should explain and plot periods with net consumption below zero");
        historyPlot.querySelector(".history-point.negative").focus();
        check(historyDetail.textContent.includes("produced") && historyDetail.textContent.includes("consumed"),
          "A focused balance point should show the source quantities");
        const selectMode = mode => historyControls.querySelector(`[data-chart-mode="${mode}"]`).click();
        selectRange(30);
        for (const mode of ["internalImport", "externalImport", "internalExport", "externalExport"]) {
          selectMode(mode);
          const sum = last30.reduce((total, point) => total + point[mode], 0);
          check(points().length === 30 && historyDetail.textContent.endsWith(`${sum} recorded in range`),
            `${mode} should use the units and dates in the selected range`);
        }
        selectRange(365);
        check(points().length === 12 && points()[0].classList.contains("missing") &&
          points()[1].getAttribute("aria-label").includes("days covered") &&
          historySource.textContent.includes("326/365 days covered"),
          "Trade history should show both an uncovered period and partial coverage of the next one");
        check(historyPlot.querySelectorAll(".history-value").length === 11,
          "Missing trade values should leave empty space on the chart");
        check(lowerInput.value === "15", "Changing chart controls should preserve an unfinished alarm edit");
        if (location.hash === "#chart") {
          selectRange(30);
          selectMode("externalImport");
        } else if (location.hash === "#chart-monthly") {
          selectMode("internalExport");
        } else {
          finishEdit();
          overview.querySelector('[data-section="pinned"] .metric[data-metric="planks"]').click();
          check(historyPanel.hidden && editor.open && !regionPicker.hidden, "Shared alert should offer regional charts");
          finishEdit();

          const alerts = overview.querySelector(".active-alerts");
          const alertCell = () => alerts.querySelector('[data-metric="salt"][data-town="1"]');
          const setSalt = async amount => {
            respond([a, { ...destination, available_resources: { 145: amount } }]);
            await poll();
          };
          filter("salt");
          overview.querySelector('[data-section="search"] [data-metric="salt"][data-town="1"]').click();
          lowerInput.value = "10";
          document.querySelector("#alert-form").requestSubmit();
          filter("planks");
          check(!alertCell(), "Salt above the lower threshold should stay out of Active alerts");
          await setSalt(10);
          check(alerts.hidden && activeAlerts.get(JSON.stringify([regions[1].key, "salt"])) === "low",
            "The live alert should be tracked at the exact threshold while the section is hidden");
          filter("salt");
          check(alerts.hidden && overview.querySelector('[data-section="search"] [data-metric="salt"][data-town="1"][data-alert]'),
            "A matching result should retain its cell highlight without the Active alerts section");
          filter("");
          check(alertCell()?.hasAttribute("data-alert"), "Clearing search should show the alert from the latest snapshot");
          await setSalt(11);
          check(!alertCell(), "Recovering on a live update should remove the alert row");
          await setSalt(9);
          alertCell().click();
          lowerInput.value = "";
          document.querySelector("#alert-form").requestSubmit();
          check(!alertCell() && document.activeElement === overview, "Clearing a hidden item's alarm should return focus to the table");
          showConnection("Export paused");
          check(alerts.hidden, "Stale snapshots should hide Active alerts");

          filter("");
          const mine = (id, region) => ({ id, region_id: region.id });
          const first = mine("test-mine-1", b);
          const second = mine("test-mine-2", a);
          const third = mine("test-mine-3", b);
          const sameRegions = [a, destination, { ...c, settled: true }];
          const dismiss = index => alerts.querySelector(`[data-dismiss-mine="${index}"]`);
          respond(sameRegions, [first, second]);
          await poll();
          check(dismiss(0) && dismiss(1) && !dismiss(2) && alerts.querySelectorAll(".mine-alert").length === 1,
            "Mine collapse events should share a row and appear in the affected regions only");
          dismiss(1).click();
          check(!dismiss(1) && dismiss(0), "Dismissing one region should leave the other visible");
          respond(sameRegions, [first, second, third]);
          await poll();
          check(dismiss(1)?.textContent === "1 · Dismiss", "A later event without a stock change should still appear");
          respond(sameRegions, [first, second]);
          await poll();
          check(!dismiss(1) && dismiss(0), "Repeated delivery should not restore a dismissed event");
          dismiss(0).click();
          check(!alerts.querySelector(".mine-alert") && document.activeElement === overview,
            "Dismissing the last mine notice should return focus to the table");
        }
      }
    }
    document.documentElement.dataset.liveFixture = "pass";
  })().catch(error => { document.documentElement.dataset.liveFixture = error.message; });
}
