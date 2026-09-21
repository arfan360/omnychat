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
  iframe.style.width = "380px";
  iframe.style.height = "560px";
  iframe.style.maxHeight = "calc(100vh - 100px)";
  iframe.style.maxWidth = "calc(100vw - 40px)";
  iframe.style.border = "none";
  iframe.style.borderRadius = "16px";
  iframe.style.boxShadow = "0 20px 25px -5px rgba(0, 0, 0, 0.2), 0 8px 10px -6px rgba(0, 0, 0, 0.2)";
  iframe.style.display = "none";
  iframe.style.marginBottom = "12px";

  // Create Floating Toggle Button
  const button = document.createElement("button");
  button.innerHTML = `
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
    </svg>
  `;
  button.style.width = "56px";
  button.style.height = "56px";
  button.style.borderRadius = "28px";
  button.style.backgroundColor = "#2563eb";
  button.style.color = "#ffffff";
  button.style.border = "none";
  button.style.cursor = "pointer";
  button.style.display = "flex";
  button.style.alignItems = "center";
  button.style.justifyContent = "center";
  button.style.boxShadow = "0 10px 15px -3px rgba(37, 99, 235, 0.4)";
  button.style.transition = "transform 0.2s ease, background-color 0.2s ease";

  button.onmouseenter = () => (button.style.transform = "scale(1.05)");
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
