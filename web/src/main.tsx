import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { App } from "./app/App";
import "maplibre-gl/dist/maplibre-gl.css";
import "./styles/global.css";
import "./styles/studio.css";
import "./styles/product.css";
import "./styles/business.css";
import "./styles/planning.css";
import "./styles/workbench.css";
ReactDOM.createRoot(document.getElementById("root")!).render(
  <BrowserRouter>
    <App />
  </BrowserRouter>,
);
import "./styles/kit.css";
import "./styles/native.css";
import "./styles/native-map.css";
import "./styles/frosted.css";
