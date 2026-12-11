import { route } from "@/lib/api";
import { listResources, listTasks, LEARNING_DISCLAIMER } from "@/lib/services/learning";

/** Learning overview: tasks (lessons, exercises, quizzes, goals, milestones) and resources. */
export const GET = route(async ({ user }) => ({ tasks: listTasks(user.id), resources: listResources(user.id), disclaimer: LEARNING_DISCLAIMER }));
