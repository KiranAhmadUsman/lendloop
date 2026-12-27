import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval(
  "mark stuck notifications as failed",
  { minutes: 15 },
  internal.notifications.failStuck,
  {},
);

export default crons;
