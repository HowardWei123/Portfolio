const projects = [
  ['F1TelemetryML', 'Driving Style Prediction Model Collection', 'HowardWei123/f1-telemetry-ml'],
  ['SpotlightAI', 'RAG-based Restaurant Recommendation System', 'zayba5/Spotlight-AI'],
  ['EmotionAI', 'Emotional Expression Neural Network', 'HowardWei123/EmotionAI'],
  ['Grasp', 'Live Quiz Platform', 'nbound/Grasp', 'https://grasp-game.vercel.app'],
  ['ByTech', 'Programming Classroom Platform', 'Teddygat0r/dualhacks', 'https://dualhacks.vercel.app'],
]

export default function Projects() {
  return projects.map(([name, description, repo, demo]) => (
    <article key={name}>
      <strong><a href={'https://github.com/' + repo} target="_blank" rel="noopener noreferrer">{name} ↗</a></strong>
      {demo && <a href={demo} target="_blank" rel="noopener noreferrer">Live demo ↗</a>}
      <p>{description}</p>
    </article>
  ))
}
