import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import Keycloak from "keycloak-js";
import App from "./App";
import "./index.css";

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("Missing root element.");
}

const root = createRoot(rootElement);
const keycloak = new Keycloak({
  url: import.meta.env.VITE_KEYCLOAK_URL,
  realm: import.meta.env.VITE_KEYCLOAK_REALM,
  clientId: import.meta.env.VITE_KEYCLOAK_CLIENT_ID,
});

root.render(<p className="startup-message">Connecting to Keycloak…</p>);

keycloak
  .init({
    onLoad: "login-required",
    pkceMethod: "S256",
    scope: "profile email",
    checkLoginIframe: false,
  })
  .then((authenticated) => {
    if (!authenticated) {
      throw new Error("Keycloak did not authenticate the user.");
    }

    root.render(
      <StrictMode>
        <App keycloak={keycloak} />
      </StrictMode>,
    );
  })
  .catch((error: unknown) => {
    const message =
      error instanceof Error ? error.message : "Keycloak sign-in failed.";
    root.render(
      <main className="startup-error">
        <h1>Unable to sign in</h1>
        <p>{message}</p>
        <p>Check that Keycloak is running and the UI environment is correct.</p>
      </main>,
    );
  });
