import { access } from "./access.js";
import { bookings } from "./bookings.js";
import { people } from "./people.js";
import { rewards } from "./rewards.js";
import { venue } from "./venue.js";
import { notifications } from "./notifications.js";

export const articles = { ...access, ...bookings, ...people, ...rewards, ...venue, ...notifications };
