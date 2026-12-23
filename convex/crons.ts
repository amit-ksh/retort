import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Does nothing unless SAMPLE_RESET is "true". Night in the US, afternoon in India.
crons.daily("start the sample workspace over", { hourUTC: 9, minuteUTC: 17 }, internal.seed.reset);

export default crons;
