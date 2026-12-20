{
  const get = selector => document.querySelector(selector);
  const check = (condition, label) => { if (!condition) throw Error(label); };
  const row = id => get('[data-section="overview"] th [data-metric="' + id + '"]');
  const cell = (id, town, section = "overview") =>
    get('[data-section="' + section + '"] [data-metric="' + id + '"][data-town="' + town + '"]');
  const expand = () => get('[data-expand="construction"]').click();
  const searchFor = (query) => {
    const input = get("#metric-search");
    input.value = query;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const thresholds = (min, max) => {
    get("#lower").value = min;
    get("#upper").value = max;
    get("#alert-form").requestSubmit();
  };

  try {
    if (location.hash === "#review") {
      get("#theme").click();
      columnAlerts.planks = { lower: 10, upper: null };
      regionAlerts.Salzburg = { planks: { lower: null, upper: 100 } };
      regionAlerts.Village = { planks: { lower: 20, upper: 50 } };
      render();
      expand();
      row("planks").click();
    } else if (location.hash === "#one-town") {
      regions.splice(1);
      render();
    } else if (location.hash === "#search-review") {
      searchFor("fee");
      get("#metric-search").focus();
    } else if (location.hash === "#search-pin-review") {
      searchFor("fee");
      // A fast CI render can finish within one clock tick. Advance exactly 250 ms.
      const pinClock = performance.now();
      const originalClock = Object.getOwnPropertyDescriptor(performance, "now");
      let pinElapsed = 0;
      Object.defineProperty(performance, "now", {configurable:true, value:()=>pinClock + pinElapsed});
      try {
        get('[data-section="search"] [data-pin="animalFeed"]').click();
      } else if (location.hash === "#alerts-review") {
        columnAlerts.planks = { lower: 25, upper: 100 };
        columnAlerts.wealth = { lower: 10000, upper: 20000 };
        regionAlerts.Salzburg = { wealth: { lower: 20000, upper: null } };
        render();
      } else {
        const board = get(".board");
        const bounds = (id, town, section) => cell(id, town, section).querySelector(".thresholds")?.textContent;
        check(document.querySelectorAll("thead .town").length === 4, "Expected four starting towns");
        check(board.getBoundingClientRect().top < 170, "Table needs to start near the toolbar");
        check(board.scrollWidth <= board.clientWidth, "Table overflows at desktop width");
        const firstTown = get(".town").getBoundingClientRect();
        const searchHeader = get("thead .search").getBoundingClientRect();
        check(firstTown.left === searchHeader.right && firstTown.top === searchHeader.top, "Search and town headers should share a row");
        check(getComputedStyle(cell("foodMonths", 0)).textAlign === "left", "Values should align left");
        check(bounds("foodMonths", 0) === "(1-)", "Lower-only threshold should be visible");
        check(!row("tools"), "Materials should start collapsed");
        const active = get(".active-alerts");
        check(active.textContent.includes("Active alerts") && !active.hidden &&
          active.nextElementSibling.querySelector(".group").textContent === "Pinned metrics",
          "Active alerts should sit above pinned metrics");
        expand();
        check(cell("planks", 0).textContent.trim() === "115", "Construction should show Planks");
        check(board.scrollHeight === board.clientHeight, "Expanded table has an inner vertical scroll");
        get('[data-section="overview"] [data-pin="tools"]').click();
        expand();
        check(!row("tools") && cell("tools", 0, "pinned"), "Tools should remain pinned after collapse");
        const pinnedOrder = () => [...document.querySelectorAll('[data-section="pinned"] .metric')].map(button => button.dataset.metric).join();
        const moveTools = (target, after) => {
          const label = get('[data-section="pinned"] [data-metric="tools"] .metric-label');
          const dataTransfer = new DataTransfer();
          label.dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer }));
          refreshTable();
          check(label.isConnected, "A live refresh should preserve the drag source");
          const bounds = target.getBoundingClientRect();
          target.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer,
            clientY: after ? bounds.bottom - 1 : bounds.top + 1 }));
          label.dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer }));
        };
        moveTools(cell("foodMonths", 0, "pinned").closest("tr"), false);
        check(pinnedOrder() === "tools,foodMonths,planks" && JSON.parse(localStorage.getItem(storageKey)).pins.join() === pinnedOrder(),
          "Dropping above a pinned row should reorder and save the pins");
        moveTools(row("foodMonths"), true);
        check(pinnedOrder() === "tools,foodMonths,planks", "Dropping outside Pinned metrics should preserve the order");
        moveTools(cell("planks", 0, "pinned").closest("tr"), true);
        check(pinnedOrder() === "foodMonths,planks,tools", "Dropping below the last pinned row should move the pin to the end");
        get('[data-section="pinned"] [data-pin="tools"]').click();
        check(!cell("tools", 0, "pinned"), "Unpin should remove Tools from pinned metrics");
  
        const scrollBefore = window.scrollY;
        row("foodMonths").click();
        check(window.scrollY === scrollBefore, "Opening the alert editor moved the page");
        const editorBounds = get("#editor").getBoundingClientRect();
        check(editorBounds.top >= 0 && editorBounds.bottom <= innerHeight, "Alert editor is outside the viewport");
        thresholds(5, 2);
        check(get("#editor").open && get("#message").textContent, "Invalid thresholds should leave the editor open");
        thresholds(2, 5);
        check(!get("#editor").open, "Valid thresholds should close the editor");
        check(bounds("foodMonths", 0) === "(2-5)", "Both shared thresholds should be visible");
        check(cell("foodMonths", 0).hasAttribute("data-alert"), "Upper threshold should highlight a town");
        check(cell("foodMonths", 1).hasAttribute("data-alert"), "Lower threshold should highlight a town");
        check(!cell("foodMonths", 2).hasAttribute("data-alert"), "Value between thresholds should be neutral");
        cell("foodMonths", 1, "pinned").click();
        thresholds("", 100);
        check(!cell("foodMonths", 1).hasAttribute("data-alert"), "Pinned edit should update the source metric");
        check(bounds("foodMonths", 1) === "(-100)" && bounds("foodMonths", 1, "pinned") === "(-100)", "Upper-only override should be visible in both rows");
        cell("foodMonths", 1).click();
        thresholds(0, "");
        check(bounds("foodMonths", 1) === "(0-)", "Zero is a valid lower threshold");
        cell("foodMonths", 1).click();
        thresholds("", "");
        check(bounds("foodMonths", 1) === undefined, "An empty override should hide thresholds");
        cell("foodMonths", 1).click();
        get("#reset").click();
        check(cell("foodMonths", 1, "pinned").hasAttribute("data-alert"), "Reset should restore the shared alert");
        check(bounds("foodMonths", 1) === "(2-5)", "Reset should restore shared threshold labels");
        row("wealth").click();
        thresholds(10000, 20000);
        check(bounds("wealth", 0) === "(10K-20K)", "Large shared thresholds should use compact notation");
        cell("wealth", 0).click();
        thresholds(13201, "");
        check(bounds("wealth", 0, "alerts") === "(13.2K-)" &&
          cell("wealth", 0, "alerts").getAttribute("aria-label").includes("lower threshold 13,201"),
          "An active alert should display a compact threshold and preserve its exact accessible value");
        cell("wealth", 0, "alerts").click();
        check(get("#lower").value === "13201", "Alert editor should retain the exact threshold");
        get("#reset").click();
        get("#add-region").click();
        check(document.querySelectorAll("thead .town").length === 5, "New town should get a column");
        check(cell("foodMonths", 4).hasAttribute("data-alert"), "New town should inherit the shared alert");
        get("#theme").click();
        check(document.documentElement.dataset.theme === "light", "Theme should switch");
        row("fuel").click();
        get("#editor").dispatchEvent(new Event("cancel", { cancelable: true }));
        check(!get("#editor").open && document.activeElement === row("fuel"), "Cancel should return focus to the row");
        searchFor("xyz-none");
        check(get(".no-results"), "No matches should show an empty state");
        check(active.hidden && !cell("foodMonths", 0, "alerts"), "Search should hide Active alerts even with no matches");
        const searchInput = get("#metric-search");
        searchInput.focus();
        searchFor("F");
        searchFor("FEE");
        check(get("#metric-search") === searchInput && document.activeElement === searchInput, "Filtering should preserve typing focus");
        check(document.querySelectorAll('tbody tr[data-section="search"]').length === 1, "Search should only show matching rows");
        check(active.hidden, "Search results should appear without the Active alerts section");
        check(cell("animalFeed", 0, "search"), "Search should find Animal Feed inside a collapsed group");
        get('[data-section="search"] th [data-metric="animalFeed"]').click();
        thresholds(10, "");
        check(bounds("animalFeed", 0, "search") === "(10-)", "Shared alert should save from search");
        cell("animalFeed", 1, "search").click();
        thresholds(15, "");
        check(cell("animalFeed", 1, "search").hasAttribute("data-alert"), "Town-specific alert should save from search");
        get('[data-section="search"] [data-pin="animalFeed"]').click();
        check(searchInput.value === "" && !get('[data-section="search"]'), "Adding a search result to pins should clear search");
        check(!active.hidden && cell("foodMonths", 0, "alerts")?.hasAttribute("data-alert"),
          "Pinning from search should restore Active alerts");
        const pinnedFeed = get('[data-section="pinned"] [data-pin="animalFeed"]');
        check(pinnedFeed?.getAttribute("aria-pressed") === "true" && document.activeElement === pinnedFeed && !row("animalFeed"),
          "The new pin should receive focus in Pinned metrics and keep Materials collapsed");
        const newPinLabel = '[data-section="pinned"] [data-metric="animalFeed"] .metric-label[data-new-pin]';
        check(get(newPinLabel) && document.querySelectorAll(".metric-label[data-new-pin]").length === 1,
          "Only the new favorite's name should flash");
        check(getComputedStyle(get(newPinLabel)).animationName === (reducedMotion.matches ? "none" : "number-update"),
          "The new favorite should use the stock update animation when motion is enabled");
        check(cell("animalFeed", 1, "alerts")?.hasAttribute("data-alert"), "Collapsed item should appear as an active alert");
        check(active.querySelectorAll('th [data-metric="animalFeed"]').length === 1,
          "A metric with multiple active towns should have only one alert row");
        pinElapsed = 250;
        refreshTable();
        check(getComputedStyle(get(newPinLabel)).animationDelay === "-0.25s",
          "Refreshing the table should continue the flash without restarting it");
      } finally {
        if (originalClock) Object.defineProperty(performance, "now", originalClock);
        else delete performance.now;
      }
      searchFor("fee");
      get('[data-section="search"] [data-pin="animalFeed"]').click();
      check(searchInput.value === "fee" && get('[data-section="search"] [data-pin="animalFeed"]').getAttribute("aria-pressed") === "false",
        "Unpinning a search result should keep the query");
      searchFor("");
      check(!get(newPinLabel), "Unpinning should remove the highlighted name");
      for (const id of ["construction", "materials"]) get(`[data-expand="${id}"]`).click();
      window.scrollTo(0, 420);
      const headerBottom = get("thead th").getBoundingClientRect().bottom;
      check(window.scrollY > 0 && Math.abs(active.getBoundingClientRect().top - headerBottom) <= 1,
        "Active alerts should stay below the town headings while scrolling");
      window.scrollTo(0, 0);
      regions.splice(1);
      render();
      check(get(".town").getBoundingClientRect().left === firstTown.left, "Single town should keep the same position");
      check(get("#overview").getBoundingClientRect().width < 440, "Single-town table should stay compact");
      document.documentElement.dataset.browserCheck = "pass";
    }
  } catch (error) {
    document.documentElement.dataset.browserCheck = error.message;
  }
}
