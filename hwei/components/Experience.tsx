const roles = [
  ['Cytokinetics', 'Associate Software Engineer', 'Sep 2025 – Present', 'Automated clinical trial data review with Python, saving over 100 hours each month.'],
  ['Cytokinetics', 'Software Engineer Intern', 'May – Aug 2025', 'Built an AI-powered data dashboard application that cut biological data analysis time by over 80%.'],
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
