import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import "./material";
import { loadAppFont } from "./styles/app-font";
import "./styles/global.css";

async function bootstrap() {
  await loadAppFont();

  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void bootstrap();
