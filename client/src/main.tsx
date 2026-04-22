import { createRoot } from "react-dom/client";
import { App } from "./App";
import { connectWS } from "./ws-client";
import "./styles/global.css";

connectWS();
createRoot(document.getElementById("root")!).render(<App />);
