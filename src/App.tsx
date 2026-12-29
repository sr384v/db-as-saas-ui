import { useCallback, useEffect, useState, type FormEvent } from "react";
import type Keycloak from "keycloak-js";
import { apiRequest, ApiError } from "./api";
import "./App.css";

type View = "admin" | "tenant";

interface TenantSummary {
  id: string;
  name: string;
  namespace: string;
  ownerEmail?: string | null;
  isActive?: boolean;
  createdAt?: string;
  instanceCount: number;
  databaseCount: number;
  storageAllocatedBytes: number;
}

interface TenantIdentity {
  tenantId: string;
  tenantName: string;
  role: string;
  teamId?: string | null;
}

interface TeamSummary {
  id: string;
  name: string;
}

interface DatabaseInstance {
  instanceId: string;
  name: string;
  initialDatabaseName: string;
  engineVersion: string;
  size: string;
  availabilityMode: "HA" | "SINGLE";
  status: string;
  credentialsRetrieved: boolean;
  serviceName: string;
  createdAt: string;
}

interface DatabaseInfo {
  databaseId: string;
  name: string;
  status: string;
}

interface OperationInfo {
  status: "PENDING" | "RUNNING" | "SUCCEEDED" | "FAILED";
  errorCode?: string | null;
  errorMessage?: string | null;
}

interface CreateInstanceResponse {
  operationUrl: string;
  name: string;
}

interface Credentials {
  username: string;
  password: string;
}

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8282";

function messageFromError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 403) {
      return "Your Keycloak account is not authorized for this resource. Check your platform-admin role or tenant assignment.";
    }
    return error.message;
  }
  return error instanceof Error ? error.message : "The request failed.";
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

function formatBytes(bytes: number): string {
  if (bytes <= 0) {
    return "0 B";
  }
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  const unitIndex = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1,
  );
  const value = bytes / 1024 ** unitIndex;
  return `${value.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}

function App({ keycloak }: { keycloak: Keycloak }) {
  const isPlatformAdmin =
    keycloak.realmAccess?.roles?.includes("platform-admin") ?? false;
  const [view] = useState<View>(isPlatformAdmin ? "admin" : "tenant");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [tenantCreated, setTenantCreated] = useState<{
    name: string;
    username: string;
  } | null>(null);

  const [tenants, setTenants] = useState<TenantSummary[]>([]);
  const [tenantName, setTenantName] = useState("");
  const [tenantAdminUsername, setTenantAdminUsername] = useState("");
  const [tenantAdminTemporaryPassword, setTenantAdminTemporaryPassword] =
    useState("");

  const [tenant, setTenant] = useState<TenantIdentity | null>(null);
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [teamName, setTeamName] = useState("");
  const [selectedTeamId, setSelectedTeamId] = useState("");
  const [teamLeadUsername, setTeamLeadUsername] = useState("");
  const [teamLeadPassword, setTeamLeadPassword] = useState("");
  const [teamMemberUsername, setTeamMemberUsername] = useState("");
  const [teamMemberPassword, setTeamMemberPassword] = useState("");
  const [instances, setInstances] = useState<DatabaseInstance[]>([]);
  const [selectedInstanceId, setSelectedInstanceId] = useState("");
  const [databases, setDatabases] = useState<DatabaseInfo[]>([]);
  const [instanceName, setInstanceName] = useState("");
  const [databaseName, setDatabaseName] = useState("");
  const [engineVersion, setEngineVersion] = useState("16");
  const [nodeSize, setNodeSize] = useState("small");
  const [availabilityMode, setAvailabilityMode] = useState<"HA" | "SINGLE">(
    "HA",
  );
  const [additionalDatabaseName, setAdditionalDatabaseName] = useState("");
  const [credentials, setCredentials] = useState<Credentials | null>(null);

  const request = useCallback(
    async <T,>(path: string, init: RequestInit = {}): Promise<T> => {
      await keycloak.updateToken(30);
      if (!keycloak.token) {
        throw new Error("The Keycloak access token is unavailable.");
      }
      return apiRequest<T>(API_BASE_URL, keycloak.token, path, init);
    },
    [keycloak],
  );

  const loadTenants = useCallback(async () => {
    const result = await request<TenantSummary[]>("/v1/admin/tenants");
    setTenants(result);
  }, [request]);

  const loadTenantWorkspace = useCallback(async () => {
    setError("");
    setCredentials(null);
    try {
      const identity = await request<TenantIdentity>("/v1/me");
      const result = await request<DatabaseInstance[]>("/v1/instances");
      setTenant(identity);
      if (identity.role === "tenant_admin") {
        const teamResult = await request<TeamSummary[]>("/v1/teams");
        setTeams(teamResult);
        setSelectedTeamId((current) =>
          teamResult.some((team) => team.id === current)
            ? current
            : (teamResult[0]?.id ?? ""),
        );
      } else {
        setTeams([]);
      }
      setInstances(result);
      setSelectedInstanceId((current) =>
        result.some((instance) => instance.instanceId === current)
          ? current
          : (result[0]?.instanceId ?? ""),
      );
    } catch (loadError) {
      setTenant(null);
      setInstances([]);
      setSelectedInstanceId("");
      setError(messageFromError(loadError));
    }
  }, [request]);

  async function createTeam(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await request<TeamSummary>("/v1/admin/teams", {
        method: "POST",
        body: JSON.stringify({ teamName }),
      });
      setTeamName("");
      const result = await request<TeamSummary[]>("/v1/teams");
      setTeams(result);
      setSelectedTeamId(result[0]?.id ?? "");
    } catch (createError) {
      setError(messageFromError(createError));
    } finally {
      setBusy(false);
    }
  }

  async function createTeamLead(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await request(`/v1/admin/teams/${encodeURIComponent(selectedTeamId)}/leads`, {
        method: "POST",
        body: JSON.stringify({
          username: teamLeadUsername,
          temporaryPassword: teamLeadPassword,
        }),
      });
      setTeamLeadUsername("");
      setTeamLeadPassword("");
      setNotice("Team lead account created. Share the username and temporary password manually.");
    } catch (createError) {
      setError(messageFromError(createError));
    } finally {
      setBusy(false);
    }
  }

  async function createTeamMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await request(`/v1/teams/${encodeURIComponent(tenant?.teamId ?? "")}/members`, {
        method: "POST",
        body: JSON.stringify({
          username: teamMemberUsername,
          temporaryPassword: teamMemberPassword,
        }),
      });
      setTeamMemberUsername("");
      setTeamMemberPassword("");
      setNotice("Team member account created. Share the username and temporary password manually.");
    } catch (createError) {
      setError(messageFromError(createError));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (view === "admin" && isPlatformAdmin) {
      setError("");
      void loadTenants().catch((loadError: unknown) =>
        setError(messageFromError(loadError)),
      );
    }
    if (view === "tenant") {
      void loadTenantWorkspace();
    }
  }, [isPlatformAdmin, loadTenantWorkspace, loadTenants, view]);

  useEffect(() => {
    if (view !== "tenant" || !selectedInstanceId) {
      setDatabases([]);
      return;
    }
    void request<DatabaseInfo[]>(
      `/v1/instances/${encodeURIComponent(selectedInstanceId)}/databases`,
    )
      .then(setDatabases)
      .catch((loadError: unknown) => setError(messageFromError(loadError)));
  }, [request, selectedInstanceId, view]);

  async function createTenant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const created = await request<TenantSummary>("/v1/admin/tenants", {
        method: "POST",
        body: JSON.stringify({
          tenantName,
          tenantAdminUsername,
          tenantAdminTemporaryPassword,
        }),
      });
      setTenantCreated({
        name: created.name,
        username: tenantAdminUsername,
      });
      setTenantName("");
      setTenantAdminUsername("");
      setTenantAdminTemporaryPassword("");
      await loadTenants();
    } catch (createError) {
      setError(messageFromError(createError));
    } finally {
      setBusy(false);
    }
  }

  async function waitForProvisioning(operationUrl: string) {
    for (let attempt = 0; attempt < 300; attempt += 1) {
      const operation = await request<OperationInfo>(operationUrl);
      if (operation.status === "SUCCEEDED") {
        return;
      }
      if (operation.status === "FAILED") {
        throw new Error(
          `Provisioning failed${operation.errorCode ? ` (${operation.errorCode})` : ""}: ${operation.errorMessage ?? "Check API logs."}`,
        );
      }
      await sleep(2000);
    }
    throw new Error("Provisioning did not finish within ten minutes.");
  }

  async function createInstance(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    setCredentials(null);
    try {
      const created = await request<CreateInstanceResponse>("/v1/instances", {
        method: "POST",
        body: JSON.stringify({
          name: instanceName,
          databaseName,
          engineVersion,
          nodeSize,
          availabilityMode,
          teamId:
            tenant?.role === "tenant_admin" ? selectedTeamId : undefined,
        }),
      });
      setNotice(`Provisioning ${created.name}. Waiting for the operation…`);
      await waitForProvisioning(created.operationUrl);
      setNotice(`${created.name} is ready.`);
      setInstanceName("");
      await loadTenantWorkspace();
    } catch (createError) {
      setError(messageFromError(createError));
    } finally {
      setBusy(false);
    }
  }

  async function createDatabase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedInstanceId) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await request<DatabaseInfo>(
        `/v1/instances/${encodeURIComponent(selectedInstanceId)}/databases`,
        {
          method: "POST",
          body: JSON.stringify({ name: additionalDatabaseName }),
        },
      );
      setNotice(`Database ${additionalDatabaseName} created.`);
      setAdditionalDatabaseName("");
      const result = await request<DatabaseInfo[]>(
        `/v1/instances/${encodeURIComponent(selectedInstanceId)}/databases`,
      );
      setDatabases(result);
    } catch (createError) {
      setError(messageFromError(createError));
    } finally {
      setBusy(false);
    }
  }

  async function revealCredentials() {
    if (!selectedInstanceId) return;
    setBusy(true);
    setError("");
    setCredentials(null);
    try {
      const result = await request<Credentials>(
        `/v1/instances/${encodeURIComponent(selectedInstanceId)}/credentials/reveal`,
        { method: "POST" },
      );
      setCredentials(result);
      setInstances((current) =>
        current.map((instance) =>
          instance.instanceId === selectedInstanceId
            ? { ...instance, credentialsRetrieved: true }
            : instance,
        ),
      );
    } catch (revealError) {
      setError(messageFromError(revealError));
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await keycloak.logout({ redirectUri: window.location.origin });
  }

  const selectedInstance = instances.find(
    (instance) => instance.instanceId === selectedInstanceId,
  );

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="DB-as-a-SaaS home">
          <span className="brand-mark">DB</span>
          <span>DB-as-a-SaaS</span>
        </a>
        <div className="topbar-actions">
          <span className="user-email">
            {keycloak.tokenParsed?.email ?? keycloak.tokenParsed?.preferred_username}
          </span>
          <button className="button button-quiet" onClick={() => void logout()}>
            Sign out
          </button>
        </div>
      </header>

      <main className="page">
        {error && (
          <div className="message message-error" role="alert">
            <span>{error}</span>
            {view === "tenant" && (
              <button
                className="button button-quiet"
                onClick={() => void loadTenantWorkspace()}
                type="button"
              >
                Retry
              </button>
            )}
          </div>
        )}
        {notice && (
          <div className="message message-success" role="status">
            {notice}
          </div>
        )}
        {tenantCreated && (
          <div
            aria-labelledby="tenant-created-title"
            aria-modal="true"
            className="modal-backdrop"
            role="dialog"
          >
            <div className="modal-card">
              <p className="eyebrow">Tenant onboarding</p>
              <h2 id="tenant-created-title">Tenant created</h2>
              <p>
                <strong>{tenantCreated.name}</strong> was created successfully.
              </p>
              <p>
                Tenant administrator username:{" "}
                <strong>{tenantCreated.username}</strong>
              </p>
              <p>
                Share the username and temporary password with the tenant
                administrator manually.
              </p>
              <button
                className="button button-primary"
                onClick={() => setTenantCreated(null)}
                type="button"
              >
                Close
              </button>
            </div>
          </div>
        )}

        {view === "admin" && isPlatformAdmin ? (
          <section>
            <div className="page-heading">
              <div>
                <p className="eyebrow">Platform</p>
                <h1>Tenant metrics</h1>
                <p className="subheading">
                  Tenant names and current resource usage across the platform.
                </p>
              </div>
            </div>

            <div className="admin-grid">
              <form className="panel form-panel" onSubmit={createTenant}>
                <div className="panel-heading">
                  <div>
                    <p className="eyebrow">Tenant onboarding</p>
                    <h2>Create a tenant</h2>
                  </div>
                </div>
                <label>
                  Company or tenant name
                  <input
                    autoComplete="organization"
                    maxLength={100}
                    onChange={(event) => setTenantName(event.target.value)}
                    required
                    value={tenantName}
                  />
                </label>
                <label>
                  Tenant administrator username
                  <input
                    autoComplete="username"
                    onChange={(event) =>
                      setTenantAdminUsername(event.target.value)
                    }
                    required
                    value={tenantAdminUsername}
                  />
                  <small>
                    A new Keycloak user will be created for this tenant.
                  </small>
                </label>
                <label>
                  Temporary password
                  <input
                    autoComplete="new-password"
                    minLength={8}
                    onChange={(event) =>
                      setTenantAdminTemporaryPassword(event.target.value)
                    }
                    required
                    type="password"
                    value={tenantAdminTemporaryPassword}
                  />
                  <small>
                    Share this manually. The user must change it on first login.
                  </small>
                </label>
                <button className="button button-primary" disabled={busy}>
                  {busy ? "Creating…" : "Create tenant"}
                </button>
              </form>

              <section className="panel">
                <div className="panel-heading">
                  <div>
                    <p className="eyebrow">Directory</p>
                    <h2>Tenants</h2>
                  </div>
                  <button
                    className="button button-quiet"
                    onClick={() =>
                      void loadTenants().catch((loadError: unknown) =>
                        setError(messageFromError(loadError)),
                      )
                    }
                    type="button"
                  >
                    Refresh
                  </button>
                </div>
                {tenants.length === 0 ? (
                  <p className="empty-state">No tenants have been created.</p>
                ) : (
                  <div className="tenant-list">
                    {tenants.map((item) => (
                      <article className="tenant-row" key={item.id}>
                        <div>
                          <strong>{item.name}</strong>
                          <span>
                            {item.instanceCount} instance
                            {item.instanceCount === 1 ? "" : "s"} ·{" "}
                            {item.databaseCount} database
                            {item.databaseCount === 1 ? "" : "s"}
                          </span>
                        </div>
                        <div className="tenant-metrics">
                          <strong>
                            {formatBytes(item.storageAllocatedBytes)}
                          </strong>
                          <span>Storage allocated</span>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </section>
        ) : (
          <section>
            <div className="page-heading">
              <div>
                <p className="eyebrow">Tenant workspace</p>
                <h1>{tenant?.tenantName ?? "Your databases"}</h1>
                <p className="subheading">
                  Provision PostgreSQL instances and manage their logical
                  databases.
                </p>
              </div>
              {tenant && (
                <span className="tenant-role">
                  {tenant.role.replace(/_/g, " ")}
                </span>
              )}
            </div>

            <div
              className={`tenant-grid ${
                tenant?.role === "tenant_admin" ||
                tenant?.role === "team_lead"
                  ? "has-side-panel"
                  : tenant?.role === "team_member"
                    ? "single-panel"
                    : ""
              }`}
            >
              {tenant?.role === "tenant_admin" && (
                <section className="panel form-panel">
                  <div className="panel-heading">
                    <div>
                      <p className="eyebrow">Teams</p>
                      <h2>Team administration</h2>
                    </div>
                  </div>
                  <form onSubmit={createTeam}>
                    <label>
                      New team name
                      <input
                        onChange={(event) => setTeamName(event.target.value)}
                        required
                        value={teamName}
                      />
                    </label>
                    <button className="button button-primary" disabled={busy}>
                      Create team
                    </button>
                  </form>
                  <label>
                    Team
                    <select
                      onChange={(event) => setSelectedTeamId(event.target.value)}
                      value={selectedTeamId}
                    >
                      {teams.map((team) => (
                        <option key={team.id} value={team.id}>
                          {team.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <form onSubmit={createTeamLead}>
                    <label>
                      Team lead username
                      <input
                        autoComplete="username"
                        onChange={(event) =>
                          setTeamLeadUsername(event.target.value)
                        }
                        required
                        value={teamLeadUsername}
                      />
                    </label>
                    <label>
                      Temporary password
                      <input
                        autoComplete="new-password"
                        minLength={8}
                        onChange={(event) =>
                          setTeamLeadPassword(event.target.value)
                        }
                        required
                        type="password"
                        value={teamLeadPassword}
                      />
                    </label>
                    <button className="button button-primary" disabled={busy || !selectedTeamId}>
                      Create team lead
                    </button>
                  </form>
                </section>
              )}
              {tenant?.role === "team_lead" && (
                <section className="panel form-panel">
                  <div className="panel-heading">
                    <div>
                      <p className="eyebrow">Team users</p>
                      <h2>Create team member</h2>
                    </div>
                  </div>
                  <form onSubmit={createTeamMember}>
                    <label>
                      Username
                      <input
                        autoComplete="username"
                        onChange={(event) =>
                          setTeamMemberUsername(event.target.value)
                        }
                        required
                        value={teamMemberUsername}
                      />
                    </label>
                    <label>
                      Temporary password
                      <input
                        autoComplete="new-password"
                        minLength={8}
                        onChange={(event) =>
                          setTeamMemberPassword(event.target.value)
                        }
                        required
                        type="password"
                        value={teamMemberPassword}
                      />
                    </label>
                    <button className="button button-primary" disabled={busy}>
                      Create team member
                    </button>
                  </form>
                </section>
              )}
              {tenant?.role !== "team_member" && (
              <form className="panel form-panel" onSubmit={createInstance}>
                <div className="panel-heading">
                  <div>
                    <p className="eyebrow">Provisioning</p>
                    <h2>New PostgreSQL instance</h2>
                  </div>
                </div>
                <label>
                  Instance name
                  <input
                    autoComplete="off"
                    maxLength={63}
                    onChange={(event) =>
                      setInstanceName(event.target.value.toLowerCase())
                    }
                    pattern="[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
                    placeholder="production"
                    required
                    value={instanceName}
                  />
                  <small>Lowercase letters, numbers, and hyphens.</small>
                </label>
                <div className="form-row">
                  <label>
                    PostgreSQL
                    <select
                      onChange={(event) => setEngineVersion(event.target.value)}
                      value={engineVersion}
                    >
                      <option value="16">Version 16</option>
                      <option value="17">Version 17</option>
                    </select>
                    <small>
                      {engineVersion === "16"
                        ? "PostgreSQL 16: mature major release for established compatibility."
                        : "PostgreSQL 17: newer major release with newer PostgreSQL features."}
                    </small>
                  </label>
                  <label>
                    Pod size
                    <select
                      onChange={(event) => setNodeSize(event.target.value)}
                      value={nodeSize}
                    >
                      <option value="small">Small</option>
                      <option value="medium">Medium</option>
                      <option value="large">Large</option>
                    </select>
                    <small>
                      {nodeSize === "small"
                        ? "Per pod, Kubernetes reserves 250m CPU (250 millicores = 0.25 CPU core) and 256Mi memory (256 mebibytes ≈ 268 MB). It may use up to 500m CPU (0.5 core) and 512Mi (≈537 MB)."
                        : nodeSize === "medium"
                          ? "Per pod, Kubernetes reserves 500m CPU (0.5 core) and 512Mi memory (≈537 MB). It may use up to 1 CPU core and 1Gi (1024Mi ≈ 1.074 GB)."
                          : "Per pod, Kubernetes reserves 1 CPU core and 1Gi memory (1024Mi ≈ 1.074 GB). It may use up to 2 CPU cores and 2Gi (2048Mi ≈ 2.147 GB)."}
                    </small>
                  </label>
                </div>
                <label>
                  Initial database name
                  <input
                    autoComplete="off"
                    maxLength={63}
                    onChange={(event) => setDatabaseName(event.target.value)}
                    pattern="[A-Za-z_][A-Za-z0-9_]{0,62}"
                    placeholder="app_db"
                    required
                    value={databaseName}
                  />
                </label>
                <fieldset className="mode-options">
                  <legend>Availability</legend>
                  <label className="radio-option">
                    <input
                      checked={availabilityMode === "HA"}
                      name="availability"
                      onChange={() => setAvailabilityMode("HA")}
                      type="radio"
                    />
                    <span>
                      <strong>High availability</strong>
                      <small>
                        CloudNativePG creates three PostgreSQL instances: one
                        primary and two streaming replicas. Writes go to the
                        primary; replicas stay synchronized. If the primary fails,
                        CloudNativePG automatically promotes a healthy replica.
                        Requires three eligible Kubernetes nodes.
                      </small>
                    </span>
                  </label>
                  <label className="radio-option">
                    <input
                      checked={availabilityMode === "SINGLE"}
                      name="availability"
                      onChange={() => setAvailabilityMode("SINGLE")}
                      type="radio"
                    />
                    <span>
                      <strong>Single instance</strong>
                      <small>
                        CloudNativePG creates one PostgreSQL instance with no
                        replicas. It is lower cost and suitable for development
                        or non-critical workloads, but it has no automatic
                        failover. A pod failure requires recovery/restart.
                      </small>
                    </span>
                  </label>
                </fieldset>
                <button
                  className="button button-primary"
                  disabled={busy || !tenant}
                >
                  {busy ? "Provisioning…" : "Create instance"}
                </button>
              </form>
              )}

              <section className="panel instance-panel">
                <div className="panel-heading">
                  <div>
                    <p className="eyebrow">Your environment</p>
                    <h2>PostgreSQL instances</h2>
                  </div>
                  <button
                    className="button button-quiet"
                    disabled={busy}
                    onClick={() => void loadTenantWorkspace()}
                    type="button"
                  >
                    Refresh
                  </button>
                </div>
                {instances.length === 0 ? (
                  <p className="empty-state">
                    No instances yet. Create one to get started.
                  </p>
                ) : (
                  <div className="instance-list">
                    {instances.map((instance) => (
                      <button
                        className={`instance-row ${instance.instanceId === selectedInstanceId ? "selected" : ""}`}
                        key={instance.instanceId}
                        onClick={() => {
                          setSelectedInstanceId(instance.instanceId);
                          setCredentials(null);
                        }}
                        type="button"
                      >
                        <span className="instance-icon">PG</span>
                        <span className="instance-main">
                          <strong>{instance.name}</strong>
                          <small>
                            PostgreSQL {instance.engineVersion} · {instance.size} ·{" "}
                            {instance.availabilityMode}
                          </small>
                        </span>
                        <span
                          className={`status-pill status-${instance.status.toLowerCase()}`}
                        >
                          {instance.status}
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {selectedInstance && (
                  <div className="instance-details">
                    <div className="detail-heading">
                      <div>
                        <p className="eyebrow">Selected instance</p>
                        <h3>{selectedInstance.name}</h3>
                      </div>
                      {selectedInstance.status === "AVAILABLE" && (
                        <button
                          className="button button-secondary"
                          disabled={
                            busy ||
                            Boolean(credentials) ||
                            selectedInstance.credentialsRetrieved
                          }
                          onClick={() => void revealCredentials()}
                          type="button"
                        >
                          {selectedInstance.credentialsRetrieved
                            ? "Credentials already revealed"
                            : credentials
                              ? "Credentials revealed"
                              : "Reveal credentials"}
                        </button>
                      )}
                    </div>
                    <dl className="instance-metadata">
                      <div>
                        <dt>Initial database</dt>
                        <dd>{selectedInstance.initialDatabaseName}</dd>
                      </div>
                      <div>
                        <dt>Service</dt>
                        <dd>{selectedInstance.serviceName}</dd>
                      </div>
                      <div>
                        <dt>Created</dt>
                        <dd>{new Date(selectedInstance.createdAt).toLocaleString()}</dd>
                      </div>
                    </dl>

                    {credentials && (
                      <div className="credentials-box" role="status">
                        <div>
                          <strong>Save these credentials now</strong>
                          <p>The API reveals this password only once.</p>
                        </div>
                        <button
                          className="button button-quiet"
                          onClick={() => setCredentials(null)}
                          type="button"
                        >
                          Hide
                        </button>
                        <code>Username: {credentials.username}</code>
                        <code>Password: {credentials.password}</code>
                      </div>
                    )}

                    <div className="database-section">
                      <div className="detail-heading">
                        <div>
                          <p className="eyebrow">Logical databases</p>
                          <h3>Databases</h3>
                        </div>
                      </div>
                      {selectedInstance.status === "AVAILABLE" && (
                        <form className="inline-form" onSubmit={createDatabase}>
                          <input
                            autoComplete="off"
                            maxLength={63}
                            onChange={(event) =>
                              setAdditionalDatabaseName(event.target.value)
                            }
                            pattern="[A-Za-z_][A-Za-z0-9_]{0,62}"
                            placeholder="reporting_db"
                            required
                            value={additionalDatabaseName}
                          />
                          <button
                            className="button button-secondary"
                            disabled={busy}
                          >
                            Add database
                          </button>
                        </form>
                      )}
                      {databases.length === 0 ? (
                        <p className="empty-state">No database metadata found.</p>
                      ) : (
                        <ul className="database-list">
                          {databases.map((database) => (
                            <li key={database.databaseId}>
                              <span>{database.name}</span>
                              <span
                                className={`status-pill status-${database.status.toLowerCase()}`}
                              >
                                {database.status}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                )}
              </section>
            </div>
          </section>
        )}
      </main>
      <footer className="footer">
        <span>DB-as-a-SaaS</span>
        <span>Database provisioning is managed by your platform operator.</span>
      </footer>
    </div>
  );
}

export default App;
