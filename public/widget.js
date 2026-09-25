(function () {
  const currentScript = document.currentScript || (function () {
    const scripts = document.getElementsByTagName("script");
    return scripts[scripts.length - 1];
  })();

  const workspaceId = currentScript ? currentScript.getAttribute("data-workspace") : "";
  if (!workspaceId) {
    console.warn("[Omnichat Widget] Missing data-workspace attribute on script tag.");
    return;
  }

  const origin = new URL(currentScript.src).origin;

  // Create Container
  const container = document.createElement("div");
  container.id = "omnichat-widget-root";
  container.style.position = "fixed";
  container.style.bottom = "20px";
  container.style.right = "20px";
  container.style.zIndex = "2147483647";
  container.style.fontFamily = "sans-serif";

  // Create Iframe Window
  const iframe = document.createElement("iframe");
  iframe.src = `${origin}/widget?workspaceId=${encodeURIComponent(workspaceId)}`;
  iframe.allow = "microphone; speaker; autoplay";
  iframe.style.width = "380px";
  iframe.style.height = "580px";
  iframe.style.maxHeight = "calc(100vh - 100px)";
  iframe.style.maxWidth = "calc(100vw - 30px)";
  iframe.style.border = "none";
  iframe.style.borderRadius = "18px";
  iframe.style.boxShadow = "0 20px 30px -5px rgba(0, 0, 0, 0.25), 0 10px 15px -5px rgba(0, 0, 0, 0.15)";
  iframe.style.display = "none";
  iframe.style.marginBottom = "12px";

  // Create Floating Toggle Button (WhatsApp Emerald Green Theme)
  const button = document.createElement("button");
  button.innerHTML = `
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"></path>
    </svg>
  `;
  button.style.width = "60px";
  button.style.height = "60px";
  button.style.borderRadius = "30px";
  button.style.backgroundColor = "#25D366";
  button.style.color = "#ffffff";
  button.style.border = "none";
  button.style.cursor = "pointer";
  button.style.display = "flex";
  button.style.alignItems = "center";
  button.style.justifyContent = "center";
  button.style.boxShadow = "0 10px 20px -3px rgba(37, 211, 102, 0.45)";
  button.style.transition = "transform 0.2s ease, background-color 0.2s ease";

  button.onmouseenter = () => (button.style.transform = "scale(1.08)");
  button.onmouseleave = () => (button.style.transform = "scale(1)");

  let isOpen = false;
  button.onclick = function () {
    isOpen = !isOpen;
    if (isOpen) {
      iframe.style.display = "block";
      button.innerHTML = `
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <line x1="18" y1="6" x2="6" y2="18"></line>
          <line x1="6" y1="6" x2="18" y2="18"></line>
        </svg>
      `;
    } else {
      iframe.style.display = "none";
      button.innerHTML = `
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
        </svg>
      `;
    }
  };

  container.appendChild(iframe);
  container.appendChild(button);
  document.body.appendChild(container);
})();
