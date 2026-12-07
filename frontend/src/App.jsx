import { lazy, Suspense } from "react";
import { BrowserRouter as Router, Route, Routes } from "react-router-dom";
import GiveProvider from "./context/GiveProvider";
import AppLayout from "./components/AppLayout";
import RequireAuth from "./components/RequireAuth";

// The projector window of the scripture display is a bare black screen, so it
// sits outside the site's layout (no navbar, footer or loading screen).
const ScriptureDisplay = lazy(() => import("./pages/ScriptureDisplay"));

function App() {
  return (
    <Router>
      <Routes>
        <Route
          path="/admin/scripture/display"
          element={
            <div className="fixed inset-0 bg-black">
              <Suspense fallback={null}>
                <RequireAuth>
                  <ScriptureDisplay />
                </RequireAuth>
              </Suspense>
            </div>
          }
        />
        <Route
          path="*"
          element={
            <GiveProvider>
              <AppLayout />
            </GiveProvider>
          }
        />
      </Routes>
    </Router>
  );
}

export default App;
