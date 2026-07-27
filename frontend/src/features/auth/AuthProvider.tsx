import { createContext, useContext, type ReactNode } from "react";
import { AUTH_TOKEN_KEY, type AuthUser } from "../../services/apiClient";

type AuthContextValue = {
  user?: AuthUser;
  checking: boolean;
  authEnabled: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
};
const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const logout = () => {
    window.localStorage.removeItem(AUTH_TOKEN_KEY);
    window.localStorage.removeItem("graduation.authUser");
  };
  const login = async () => undefined;
  return <AuthContext.Provider value={{ user: LOCAL_ADMIN, checking: false, authEnabled: false, login, logout }}>{children}</AuthContext.Provider>;
}

const LOCAL_ADMIN: AuthUser = {
  sub: "local",
  email: "local@system",
  name: "Quản trị cục bộ",
  role: "ADMIN",
};

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}
