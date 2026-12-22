// Line ranges of pp-claim-intelligence-main/index.html that the port may read (spec section 10).
// 5598–5792 (Innovation KPI) and everything before 2436 (Firebase, users, logos) stay out.
export const LEGACY_RANGES = [[2436, 5597], [5793, 6446]];

// In-range lines whose 7+ digit runs are hash and time constants, safe to keep.
// Every other in-range line with such a run is a comment that may hold real data and is blanked.
export const ALLOWED_LONG_DIGIT_LINES = [2452, 2453, 2454, 2455, 2554, 4589, 5044];
