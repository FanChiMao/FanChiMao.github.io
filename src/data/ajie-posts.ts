/**
 * Every Ajie post that can be liked: the file name (without .json) of each post in
 * src/content/ajie/. Pure data, shared by the site and the stats Worker
 * (workers/achievement-stats), which only accepts likes on these IDs.
 *
 * Adding a post: add its ID here too (the site build fails with a reminder if a published
 * post is missing), then redeploy the Worker so it accepts likes on it.
 */
export const AJIE_POST_IDS = ['2025-10-04-adoption', '2025-10-11-first-vet-visit', '2025-10-19-meds-and-wet-food', '2025-10-26-eye-specialist', '2025-10-27-the-decision', '2025-11-06-waiting-for-surgery', '2025-11-12-unexpected-hope', '2025-11-19-back-to-normal', '2025-11-20-cold-and-recovery', '2025-11-24-finally-good-news', '2025-12-04-comfortable-routine', '2025-12-05-ajie-snoring', '2025-12-09-dental-problem', '2025-12-16-first-pet-hotel', '2025-12-22-back-home-again', '2025-12-28-eye-recovery-and-coughing', '2026-01-04-sleepy-tongue-out', '2026-01-09-ajie-first-tricks', '2026-01-16-first-zoomies', '2026-01-17-first-bath', '2026-01-31-quiet-days-and-staring', '2026-02-01-dental-surgery-consultation', '2026-02-10-first-hometown-stay', '2026-02-20-unused-cat-tree', '2026-02-21-ajie-custom-gifts', '2026-02-28-ajie-first-cuddles', '2026-03-02-half-mouth-tooth-extraction', '2026-03-09-difficult-postoperative-recovery', '2026-03-12-no-second-surgery', '2026-03-20-pet-sitter-care', '2026-03-23-finally-victory'] as const;
