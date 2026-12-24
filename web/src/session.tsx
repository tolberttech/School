import { useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Currency, Role, Term } from "@shared/domain";
import { api, ApiError, whenSignedOut } from "./api";
import { store, useQueueFor } from "./offline";

export type Me = {
  user: { id: string; name: string; email: string | null; phone: string | null; role: Role; mustChangePassword: boolean };
  school: {
    id: string; name: string; county: string; city: string; phone: string; email: string; motto: string; principal: string;
    passMark: number; examWeight: number; currency: Currency; rate: number; onboardedAt: string | null;
  };
  year: { id: string; name: string; startsOn: string; endsOn: string; openTerms: Term[] } | null;
};
type Session = { me: Me | null | undefined; unreachable: boolean; refresh: () => Promise<void>; enter: (m: Me) => void; leave: () => Promise<void> };

const Ctx = createContext<Session>(null!);
export const useSession = () => useContext(Ctx);
/** For screens that only render once someone is signed in. */
export const useMe = () => useContext(Ctx).me as Me;

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [unreachable, setUnreachable] = useState(false);
  const qc = useQueryClient();

  const enter = useCallback((m: Me) => {
    store.set("me", m);
    useQueueFor(m.user.id);
    setUnreachable(false);
    setMe(m);
  }, []);
  const refresh = useCallback(async () => {
    try { enter(await api<Me>("/me")); }
    catch (e) {
      if (!(e instanceof ApiError)) throw e;
      if (e.status === 401) return setMe(null);
      const saved = store.get<Me>("me");
      if (saved) { useQueueFor(saved.user.id); setMe((m) => m ?? saved); } else setUnreachable(true);
    }
  }, [enter]);
  const leave = useCallback(async () => {
    await api("/auth/logout", "POST", {});
    // Phones get shared. Leave no names or marks behind.
    store.clear();
    qc.clear();
    setMe(null);
  }, [qc]);

  useEffect(() => {
    whenSignedOut(() => { qc.clear(); setMe(null); });
    void refresh();
  }, [refresh, qc]);

  const value = useMemo(() => ({ me, unreachable, refresh, enter, leave }), [me, unreachable, refresh, enter, leave]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
