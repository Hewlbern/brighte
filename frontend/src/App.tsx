import { useState } from "react";
import { RegisterForm } from "./components/RegisterForm";
import { LeadsList } from "./components/LeadsList";
import { LeadDetail } from "./components/LeadDetail";

type View = "form" | "dashboard";

function App() {
  const [view, setView] = useState<View>("dashboard");
  const [selectedLeadId, setSelectedLeadId] = useState<number | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  function handleRegistered() {
    setRefreshKey((k) => k + 1);
    setTimeout(() => setView("dashboard"), 1500);
  }

  return (
    <div className="app">
      <header>
        <div className="header-content">
          <h1>Brighte Eats</h1>
          <nav>
            <button
              className={view === "dashboard" && !selectedLeadId ? "active" : ""}
              onClick={() => {
                setView("dashboard");
                setSelectedLeadId(null);
              }}
            >
              Dashboard
            </button>
            <button
              className={view === "form" ? "active" : ""}
              onClick={() => {
                setView("form");
                setSelectedLeadId(null);
              }}
            >
              Register Interest
            </button>
          </nav>
        </div>
      </header>

      <main>
        {view === "form" ? (
          <RegisterForm onRegistered={handleRegistered} />
        ) : selectedLeadId ? (
          <LeadDetail
            leadId={selectedLeadId}
            onBack={() => setSelectedLeadId(null)}
          />
        ) : (
          <LeadsList
            refreshKey={refreshKey}
            onSelectLead={(id) => setSelectedLeadId(id)}
          />
        )}
      </main>
    </div>
  );
}

export default App;
