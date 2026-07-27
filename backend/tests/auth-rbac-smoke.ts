import { PrismaClient, UserRole } from "@prisma/client";
import { authenticate, request } from "./api-test-client";

const apiBase = "http://127.0.0.1:3001/api";
const prisma = new PrismaClient();

async function main() {
  const email = `reviewer-smoke-${Date.now()}@nctu.local`;
  const password = "ReviewerSmoke123!";
  const newPassword = "ReviewerSmoke456!";
  let userId = "";
  try {
    await authenticate();
    const user = await request<{ id: string }>("/auth/users", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password, name: "Người duyệt kiểm thử", role: UserRole.REVIEWER }),
    });
    userId = user.id;
    const login = await fetch(`${apiBase}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    let token = (await login.json() as { accessToken: string }).accessToken;
    const list = await fetch(`${apiBase}/campaigns`, { headers: { authorization: `Bearer ${token}` } });
    const changed = await fetch(`${apiBase}/auth/password`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ currentPassword: password, newPassword }),
    });
    const expiredAfterChange = await fetch(`${apiBase}/campaigns`, { headers: { authorization: `Bearer ${token}` } });
    const secondLogin = await fetch(`${apiBase}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: newPassword }),
    });
    token = (await secondLogin.json() as { accessToken: string }).accessToken;
    const create = await fetch(`${apiBase}/campaigns`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ name: "Không được tạo", faculty: "Test", prompt: "test", aspectRatio: "3:4" }),
    });
    const anonymous = await fetch(`${apiBase}/campaigns`);
    await request(`/auth/users/${userId}/active`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ active: false }),
    });
    const inactive = await fetch(`${apiBase}/campaigns`, { headers: { authorization: `Bearer ${token}` } });
    if (!login.ok || list.status !== 200 || changed.status !== 200 || expiredAfterChange.status !== 401 || !secondLogin.ok || create.status !== 403 || anonymous.status !== 401 || inactive.status !== 401) {
      throw new Error(`RBAC không đúng: login=${login.status}, list=${list.status}, change=${changed.status}, oldToken=${expiredAfterChange.status}, loginAgain=${secondLogin.status}, create=${create.status}, anonymous=${anonymous.status}, inactive=${inactive.status}`);
    }
    console.log(JSON.stringify({ status: "ok", reviewerRead: list.status, reviewerWrite: create.status, passwordChanged: changed.status, oldTokenAfterChange: expiredAfterChange.status, anonymous: anonymous.status, inactiveUser: inactive.status }));
  } finally {
    if (userId) await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
    await prisma.$disconnect();
  }
}

void main();
