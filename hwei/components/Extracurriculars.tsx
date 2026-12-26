const activities = [
  ['AI & ML SJSU', 'Associate Software Engineer', 'Sep 2024 – May 2025', 'Deployed API endpoints and frontend components for official website.'],
  ['Google Developer Group', 'Machine Learning Lead Associate', 'Sep – Dec 2024', 'Led a 25-person machine learning team in developing AI trade analysis features.'],
]

export default function Extracurriculars() {
  return activities.map(([organization, role, dates, description]) => (
    <details key={organization + role}>
      <summary>
        <span><strong>{organization}</strong>{role}</span>
        <small>{dates}</small>
        <span className="plus" aria-hidden />
      </summary>
      <p>{description}</p>
    </details>
  ))
}
