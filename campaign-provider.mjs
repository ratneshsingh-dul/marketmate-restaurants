// The provider offers suggestions. The intake validates and saves the owner's answers.
export const demoCampaignProvider = {
  name: 'demo',
  suggestBudget(goal) {
    const amount = '(\\d{1,7}|\\d{1,3}(?:,\\d{3}){1,2})';
    const match = goal.match(new RegExp('\\bbudget\\s*(?:of\\s+|is\\s+|:\\s*)?₹\\s*' + amount + '(?!\\d|[,.]\\d)', 'i'))
      ?? goal.match(new RegExp('₹\\s*' + amount + '\\s+budget\\b', 'i'));
    if (!match) return null;
    const value = Number(match[1].replaceAll(',', ''));
    return value <= 1_000_000 ? value : null;
  },
};
