// Railway-Konfiguration des Dienstes mise-en-place (Infrastructure as Code).
// Ersetzt railway.json (Config as Code, ab 2026-12-01 nicht mehr gelesen).
// Wird nicht beim Deploy gelesen, sondern per `railway config apply`
// eingespielt; Ablauf in docs/railway-iac.md.
import { defineRailway, github, project, service } from "railway/iac";

// Dieses Repo verwaltet im Projekt "Mise en Place" nur seinen eigenen Dienst.
// companion (Repo sprachkurs) und Postgres bleiben unberührt.
export const partial = "mise-en-place";

export default defineRailway(() => {
  const miseEnPlace = service("mise-en-place", {
    source: github("dragondiver/mise-en-place", { branch: "main", checkSuites: true }),
    // Gebaut wird das Dockerfile im Repo-Wurzelverzeichnis. Ohne diese Angabe
    // würde der Dashboard-Wert RAILPACK festgeschrieben.
    build: { buildEnvironment: "V3", builder: "DOCKERFILE", dockerfilePath: "/Dockerfile" },
    // npm start führt zuerst `prisma migrate deploy` aus, dann `next start`.
    start: "npm start",
    healthcheck: "/api/health",
    healthcheckTimeout: 30,
    // Restart-Policy ON_FAILURE mit 3 Versuchen. ON_FAILURE ist Railways
    // Standard und wird als null gespeichert; ausdrücklich gesetzt bliebe
    // `railway config plan` dauerhaft bei einer Änderung.
    deploy: { restartPolicyMaxRetries: 3 },
    replicas: { "europe-west4-drams3a": 1 },
  });

  return project("Mise en Place", {
    // Variablen bleiben im Dashboard bzw. in 1Password, nicht in dieser Datei.
    variables: { managed: false },
    resources: [miseEnPlace],
  });
});
