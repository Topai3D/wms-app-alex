// kept apart from MovementChart so importing these does not pull recharts into the main bundle
export type DayPoint = { day: string; receipts: number; issues: number }
// validated pair (CVD + contrast): receipts blue, issues orange; text stays in ink colors
export const C_RECEIPT = '#2a78d6', C_ISSUE = '#eb6834'
