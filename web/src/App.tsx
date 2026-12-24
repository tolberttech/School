import { Component, lazy, Suspense, type ReactNode } from "react";
import { Navigate, Outlet, Route, Routes, useLocation } from "react-router";
import type { Role } from "@shared/domain";
import { SessionProvider, useMe, useSession } from "./session";

const Landing = lazy(() => import("./pages/Landing"));
const Owner = lazy(() => import("./pages/Owner"));
const Login = lazy(() => import("./pages/Auth").then((m) => ({ default: m.Login })));
const Signup = lazy(() => import("./pages/Auth").then((m) => ({ default: m.Signup })));
const NewPassword = lazy(() => import("./pages/Auth").then((m) => ({ default: m.NewPassword })));
const Setup = lazy(() => import("./pages/Setup"));
const Shell = lazy(() => import("./ui/Shell"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const Attendance = lazy(() => import("./pages/Attendance"));
const Marks = lazy(() => import("./pages/Marks"));
const Students = lazy(() => import("./pages/Students"));
const Import = lazy(() => import("./pages/Import"));
const Student = lazy(() => import("./pages/Student"));
const StudentForm = lazy(() => import("./pages/StudentForm"));
const Classes = lazy(() => import("./pages/Classes"));
const ClassPage = lazy(() => import("./pages/Class"));
const Promotion = lazy(() => import("./pages/Promotion"));
const Reports = lazy(() => import("./pages/Reports"));
const Fees = lazy(() => import("./pages/Fees"));
const Receipt = lazy(() => import("./pages/Receipt"));
const Staff = lazy(() => import("./pages/Staff"));
const Settings = lazy(() => import("./pages/Settings"));

class Catch extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return <div className="empty"><h1>This page stopped working</h1><p>Your saved records are safe. Reload to carry on.</p>
      <button className="btn primary" onClick={() => location.reload()}>Reload</button></div>;
  }
}

/** Sends each person to the right place: sign in, own password, setup, then the app. */
function Gate({ stage }: { stage: "guest" | "password" | "setup" | "app" }) {
  const { me, unreachable, refresh } = useSession();
  const { pathname } = useLocation();
  if (me === undefined) return unreachable
    ? <div className="empty"><h1>No connection</h1><p>The school's records could not be reached.</p><button className="btn primary" onClick={() => void refresh()}>Try again</button></div>
    : <p className="loading" role="status">Loading…</p>;
  const at = !me ? "guest" : me.user.mustChangePassword ? "password" : !me.school.onboardedAt ? "setup" : "app";
  if (at === stage) return <Outlet />;
  const from = stage === "app" && at === "guest" ? { from: pathname } : undefined;
  return <Navigate replace state={from} to={{ guest: "/login", password: "/new-password", setup: "/setup", app: "/app" }[at]} />;
}
function Only({ roles }: { roles: Role[] }) {
  return roles.includes(useMe().user.role) ? <Outlet />
    : <div className="panel empty"><h2>This page is not part of your role</h2><p>Ask your administrator if you need it.</p></div>;
}

const NotFound = () => <div className="empty"><h1>Page not found</h1><p>The address may be mistyped, or the page has moved.</p><a className="btn" href="/app">Go to my school</a></div>;

export default function App() {
  return (
    <Catch><Suspense fallback={<p className="loading" role="status">Loading…</p>}>
      <Routes>
        <Route index element={<Landing />} />
        <Route path="owner" element={<Owner />} />
        <Route element={<SessionProvider><Outlet /></SessionProvider>}>
          <Route element={<Gate stage="guest" />}><Route path="login" element={<Login />} /><Route path="signup" element={<Signup />} /></Route>
          <Route element={<Gate stage="password" />}><Route path="new-password" element={<NewPassword />} /></Route>
          <Route element={<Gate stage="setup" />}><Route path="setup" element={<Setup />} /></Route>
          <Route element={<Gate stage="app" />}>
            <Route path="app" element={<Shell />}>
              <Route index element={<Dashboard />} />
              <Route path="students" element={<Students />} />
              <Route path="students/:id" element={<Student />} />
              <Route path="settings" element={<Settings />} />
              <Route element={<Only roles={["admin", "registrar"]} />}>
                <Route path="students/new" element={<StudentForm />} />
                <Route path="students/import" element={<Import />} />
                <Route path="students/:id/edit" element={<StudentForm />} />
                <Route path="classes/:id/place" element={<Promotion />} />
              </Route>
              <Route element={<Only roles={["admin", "registrar", "teacher"]} />}>
                <Route path="attendance" element={<Attendance />} />
                <Route path="marks" element={<Marks />} />
                <Route path="classes" element={<Classes />} />
                <Route path="classes/:id" element={<ClassPage />} />
                <Route path="reports" element={<Reports />} />
              </Route>
              <Route element={<Only roles={["admin", "bursar"]} />}>
                <Route path="fees" element={<Fees />} />
                <Route path="receipts/:id" element={<Receipt />} />
              </Route>
              <Route element={<Only roles={["admin"]} />}><Route path="staff" element={<Staff />} /></Route>
              <Route path="*" element={<NotFound />} />
            </Route>
          </Route>
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense></Catch>
  );
}
