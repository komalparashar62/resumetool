import { route } from "@/lib/api";
import { fileResponse } from "@/lib/files";
import { audit } from "@/lib/audit";
import { exportProfile } from "@/lib/services/profile";

/** Download all of the user's profile data as JSON. */
export const GET = route(async ({ user }) => {
  const data = exportProfile(user.id);
  audit(user.id, "profile.export", "profile", user.id);
  return fileResponse(Buffer.from(JSON.stringify(data, null, 2), "utf8"), `careeros-profile-${data.exportedAt.slice(0, 10)}.json`, "application/json");
});
