export const localProfileCriteria = [
  {
    id: "verification",
    title: "Google verification status",
    help: "Aapke Google account mein profile verified dikh rahi hai ya nahi, khud confirm karein.",
    action: "Business Profile account mein verification status check karein. Agar pending ho, Google ke official verification flow ko complete karein.",
  },
  {
    id: "businessName",
    title: "Business name",
    help: "Google par wahi real-world business name rakhein jo customers aapko pehchante hain.",
    action: "Business name ko signage, website aur real-world branding se match karein. Extra keywords ya offers name mein na jodein.",
  },
  {
    id: "category",
    title: "Business category",
    help: "Primary category aapke main business ko sabse accurately describe karti ho.",
    action: "Sabse relevant primary category chunein. Sirf real services se related secondary categories rakhein.",
  },
  {
    id: "addressArea",
    title: "Address or service area",
    help: "Customer-facing address ya service area sahi aur current ho.",
    action: "Address pin, suite details aur service areas ko verify karein. Jo area serve nahi karte, usse remove karein.",
  },
  {
    id: "contact",
    title: "Phone and website",
    help: "Phone number connect ho aur website sahi page par khule.",
    action: "Phone number call karke check karein aur website URL ko HTTPS, correct business aur working page ke liye verify karein.",
  },
  {
    id: "hours",
    title: "Opening hours",
    help: "Regular aur holiday/special hours updated hon.",
    action: "Har din ke opening hours check karein. Holiday hours aur temporary closures bhi update karein.",
  },
  {
    id: "description",
    title: "Business description",
    help: "Description original, clear aur aapki real services ke baare mein ho.",
    action: "Seedhi language mein business, main services aur customers ko milne wali help batayein. Repeated keywords se bachein.",
  },
  {
    id: "services",
    title: "Services or products",
    help: "Important services/products aur unke short details listed hon.",
    action: "Main services/products add karein. Names aur descriptions customer-friendly aur accurate rakhein.",
  },
  {
    id: "photos",
    title: "Recent photos",
    help: "Real, clear photos business ko current aur samajhne layak dikhayein.",
    action: "Original exterior, interior, team aur work photos add karein. Sirf wahi images use karein jo business ko accurately dikhati hain.",
  },
  {
    id: "reviews",
    title: "Review responses",
    help: "Naye reviews ko regular aur professional tareeke se answer kiya jata ho.",
    action: "Recent unanswered reviews ka respectful reply karein. Private customer details public reply mein na likhein.",
  },
  {
    id: "consistency",
    title: "Business detail consistency",
    help: "Website par name, address/service area aur phone profile se match karein.",
    action: "Website contact page aur profile par name, address/service area aur phone ko compare karke differences correct karein.",
  },
] as const;

export type LocalAuditAnswer = "done" | "missing" | "unsure";
export type LocalAuditAnswers = Record<(typeof localProfileCriteria)[number]["id"], LocalAuditAnswer>;

export function buildLocalProfileAudit(answers: LocalAuditAnswers) {
  const completed = localProfileCriteria.filter(item => answers[item.id] === "done").length;
  const recommendations = localProfileCriteria
    .filter(item => answers[item.id] !== "done")
    .map((item, index) => ({
      id: item.id,
      priority: index < 3 ? "High" : "Next",
      title: item.title,
      action: item.action,
      status: answers[item.id],
    }));

  return {
    score: Math.round((completed / localProfileCriteria.length) * 100),
    completed,
    total: localProfileCriteria.length,
    recommendations,
    source: "Customer self-check; Google profile data was not fetched.",
  };
}
