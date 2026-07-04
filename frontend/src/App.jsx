import { useEffect } from "react";
import AppPage from "./pages/AppPage";
import logo from "./assets/logo.png";
import "./styles/index.css";

export default function App() {
  useEffect(() => {
    const link = document.querySelector("link[rel~='icon']") || document.createElement("link");
    link.type = "image/png";
    link.rel = "icon";
    link.href = logo;
    document.getElementsByTagName("head")[0].appendChild(link);
  }, []);

  return <AppPage />;
}
