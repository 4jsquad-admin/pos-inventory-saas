import { orgContext } from "../../lib/org";

export const dynamic = "force-dynamic";

export default async function Home() {
  const { user, org, role, locations } = await orgContext();
  return (
    <main>
      <h1>{org.name}</h1>
      <p>
        Signed in as {user.email} ({role.replace("_", " ")}). Plan: {org.plan}.
      </p>
      <h2>Locations</h2>
      <ul>
        {locations.map((l) => (
          <li key={l.id}>
            {l.name} ({l.type})
          </li>
        ))}
      </ul>
    </main>
  );
}
