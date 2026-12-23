const roles = [
  ['Cytokinetics', 'Associate Software Engineer', 'Sep 2025 – Present', 'I automated clinical trial data review with Python, saving over 100 hours each month.'],
  ['Cytokinetics', 'Software Engineer Intern', 'May – Aug 2025', 'I built an AI dashboard that cut biological data analysis time by over 80%.'],
  ['AI & ML SJSU', 'Associate Software Engineer', 'Sep 2024 – May 2025', 'I built React tools for sharing posts and publishing events.'],
  ['Google Developer Group', 'Machine Learning Lead Associate', 'Sep – Dec 2024', 'I led a 25-person machine learning team on a simulated trading platform.'],
]

export default function Experience() {
  return roles.map(([company, role, dates, description]) => (
    <details key={company + role}>
      <summary>
        <span><strong>{company}</strong>{role}</span>
        <small>{dates}</small>
        <span className="plus" aria-hidden />
      </summary>
      <p>{description}</p>
    </details>
  ))
}
