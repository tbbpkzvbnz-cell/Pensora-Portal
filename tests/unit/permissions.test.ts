import { describe, expect, it } from "vitest";
import { DEFAULT_GRANTS, LOCKED_GL_PERMISSIONS, PERMISSIONS, ROLES, ROLE_SCOPE } from "@/server/authz/permissions";

describe("Berechtigungen", () => {
  it("every role has a scope and only known permissions", () => {
    for (const r of ROLES) {
      expect(ROLE_SCOPE[r]).toBeDefined();
      for (const p of DEFAULT_GRANTS[r]) expect(PERMISSIONS).toHaveProperty(p);
    }
  });
  it("Pensora GL holds the lock-out-protected permissions", () => {
    for (const p of LOCKED_GL_PERMISSIONS) expect(DEFAULT_GRANTS.pensora_gl).toContain(p);
  });
  it("Closer is prepared but disabled", () => {
    // Cannot log in until Pensora GL grants "role.login"; read-only on handed-over cases.
    expect(DEFAULT_GRANTS.pensora_closer).not.toContain("role.login");
    expect(DEFAULT_GRANTS.pensora_closer).toContain("responses.view");
    expect(DEFAULT_GRANTS.pensora_closer).not.toContain("customers.edit");
    expect(ROLE_SCOPE.pensora_closer).toBe("submitted");
  });
  it("answers of the Zentralstelle only for Pensora GL, back office and closer", () => {
    for (const r of ["pensora_gl", "pensora_backoffice", "pensora_closer"] as const) expect(DEFAULT_GRANTS[r]).toContain("responses.view");
    for (const r of ["broker_gl", "broker_advisor", "pensora_advisor"] as const) expect(DEFAULT_GRANTS[r]).not.toContain("responses.view");
  });
  it("only Pensora GL may change outcome statuses and transmit is back-office/GL", () => {
    const holders = (p: keyof typeof PERMISSIONS) => ROLES.filter((r) => DEFAULT_GRANTS[r].includes(p));
    expect(holders("applications.change_outcome")).toEqual(["pensora_gl"]);
    expect(holders("review.transmit").sort()).toEqual(["pensora_backoffice", "pensora_gl"]);
  });
  it("brokers never see internal notes and are scoped to firm/own", () => {
    expect(DEFAULT_GRANTS.broker_gl).not.toContain("notes.view_internal");
    expect(DEFAULT_GRANTS.broker_advisor).not.toContain("notes.view_internal");
    expect(ROLE_SCOPE.broker_gl).toBe("firm");
    expect(ROLE_SCOPE.broker_advisor).toBe("own");
  });
});
