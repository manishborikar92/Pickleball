import "server-only";
import { getLaunchAssignment } from "../dal/adminOperations";
import { documentationTopics } from "./topics";
import { articles } from "./articles";
import { screenshots } from "./screenshots";

export async function getGuide(session) {
  const launch = await getLaunchAssignment(session);
  const visible = documentationTopics(session, launch);
  const index = visible.map(({ id, title, group, panel, terms }) => ({ id, title, group, panel, terms }));
  const article = id => {
    const topic = visible.find(item => item.id === id);
    if (!topic) return null;
    const images = screenshots.filter(image => {
      if (image.topic !== id) return false;
      if (!image.role && !image.requires) return true;
      return (topic.assignments ?? [launch]).some(assignment => assignment &&
        (!image.role || assignment.role === image.role) &&
        (image.requires ?? []).every(required => visible.some(item =>
          item.id === required && item.assignments?.includes(assignment))));
    });
    return { ...topic, ...articles[id], images };
  };
  return { index, article };
}
