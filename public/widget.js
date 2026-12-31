(function () {
  var scriptTag = document.currentScript || document.querySelector("script[data-workspace]");
  if (!scriptTag) {
    console.error("heyo widget: unable to find script tag with data-workspace");
    return;
  }

  var workspaceId = scriptTag.getAttribute("data-workspace");
  var position = scriptTag.getAttribute("data-position") === "left" ? "left" : "right";
  var rawHost = scriptTag.getAttribute("data-host");

  if (!workspaceId) {
    console.error("heyo widget: data-workspace attribute is required");
    return;
  }

  var host = window.location.origin;
  try {
    if (rawHost) {
      host = new URL(rawHost, window.location.href).origin;
    } else if (scriptTag.src) {
      host = new URL(scriptTag.src, window.location.href).origin;
    }
  } catch (e) {
    host = window.location.origin;
  }

  var storageKey = "heyo_visitor_token_" + encodeURIComponent(workspaceId);

  function readToken() {
    try {
      return localStorage.getItem(storageKey);
    } catch (e) {
      return null;
    }
  }

  function writeToken(token) {
    try {
      localStorage.setItem(storageKey, token);
    } catch (e) {
      // ignore storage errors in private/sandboxed frames
    }
  }

  function createToken() {
    return typeof crypto !== "undefined" && crypto.randomUUID
      ? "v_" + crypto.randomUUID()
      : "v_" + Date.now() + "_" + Math.random().toString(36).slice(2, 9);
  }

  var visitorToken = readToken();
  if (!visitorToken) {
    visitorToken = createToken();
    writeToken(visitorToken);
  }

  function buildEmbedUrl() {
    return (
      host +
      "/embed/" +
      encodeURIComponent(workspaceId) +
      "?visitor_token=" +
      encodeURIComponent(visitorToken) +
      "&position=" +
      encodeURIComponent(position)
    );
  }

  var iframe = document.createElement("iframe");
  iframe.src = buildEmbedUrl();
  iframe.title = "Heyo Support Chat";
  iframe.setAttribute("aria-label", "Heyo Support Chat");

  function setProp(prop, val) {
    iframe.style.setProperty(prop, val, "important");
  }

  setProp("position", "fixed");
  setProp("border", "none");
  setProp("z-index", "2147483647");
  setProp("background", "transparent");
  setProp("color-scheme", "auto");

  var isExpanded = false;
  var prevBodyOverflow = null;

  function lockBodyOverflow() {
    if (prevBodyOverflow === null) {
      prevBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
  }

  function restoreBodyOverflow() {
    if (prevBodyOverflow !== null) {
      document.body.style.overflow = prevBodyOverflow;
      prevBodyOverflow = null;
    }
  }

  function applyHorizontalOffset(offset) {
    if (position === "left") {
      setProp("left", offset);
      setProp("right", "auto");
    } else {
      setProp("right", offset);
      setProp("left", "auto");
    }
  }

  function applyLayout() {
    if (!isExpanded) {
      restoreBodyOverflow();
      setProp("width", "64px");
      setProp("height", "64px");
      setProp("max-height", "none");
      setProp("bottom", "16px");
      setProp("box-shadow", "0 12px 32px -8px rgba(0,0,0,0.35)");
      setProp("border-radius", "9999px");
      applyHorizontalOffset("16px");
      return;
    }

    if (window.innerWidth < 640) {
      lockBodyOverflow();
      setProp("width", "100vw");
      setProp("height", "100dvh");
      setProp("max-height", "none");
      setProp("bottom", "0");
      setProp("box-shadow", "none");
      setProp("border-radius", "0");
      applyHorizontalOffset("0");
    } else {
      restoreBodyOverflow();
      setProp("width", "380px");
      setProp("height", "640px");
      setProp("max-height", "calc(100vh - 40px)");
      setProp("bottom", "20px");
      setProp("box-shadow", "none");
      setProp("border-radius", "16px");
      applyHorizontalOffset("20px");
    }
  }

  applyLayout();

  var existing = document.getElementById("heyo-widget-container");
  if (existing) {
    existing.remove();
  }

  var container = document.createElement("div");
  container.id = "heyo-widget-container";
  container.appendChild(iframe);
  document.body.appendChild(container);

  window.addEventListener("resize", function () {
    if (isExpanded) {
      applyLayout();
    }
  });

  window.addEventListener("message", function (event) {
    if (event.origin !== host || event.source !== iframe.contentWindow) return;
    var data = event.data;
    if (!data) return;

    if (data.type === "heyo:resize") {
      isExpanded = Boolean(data.expanded);
      applyLayout();
    } else if (data.type === "heyo:reposition") {
      position = data.position === "left" ? "left" : "right";
      applyLayout();
    } else if (data.type === "heyo:reset_session") {
      try {
        localStorage.removeItem(storageKey);
      } catch (e) {}
      isExpanded = false;
      applyLayout();
      visitorToken = createToken();
      writeToken(visitorToken);
      iframe.src = buildEmbedUrl();
    } else if (data.type === "heyo:ready") {
      if (iframe && iframe.contentWindow) {
        iframe.contentWindow.postMessage(
          { type: "heyo:init", origin: window.location.origin },
          host
        );
      }
    }
  });
})();
