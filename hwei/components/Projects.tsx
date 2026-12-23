const projects = [
  ['F1 Telemetry', 'I trained four models to predict driving style from 146,000+ F1 corner samples.', 'HowardWei123/f1-telemetry-ml'],
  ['SpotlightAI', 'SpotlightAI recommends nearby restaurants based on reviews and location.', 'zayba5/Spotlight-AI'],
  ['EmotionAI', 'EmotionAI detects facial expressions in live webcam footage.', 'HowardWei123/EmotionAI'],
  ['ByTech', 'ByTech lets programming teachers create lessons and manage student records.', 'Teddygat0r/dualhacks', 'https://dualhacks.vercel.app'],
]

export default function Projects() {
  return projects.map(([name, description, repo, demo]) => (
    <article key={name}>
      <strong><a href={'https://github.com/' + repo}>{name} ↗</a></strong>
      {demo && <a href={demo}>Live demo ↗</a>}
      <p>{description}</p>
    </article>
  ))
}
