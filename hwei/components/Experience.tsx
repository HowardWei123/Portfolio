'use client';

import { useState, useEffect } from 'react';

interface ExperienceItem {
  title: string;
  organization: string;
  period: string;
  location: string;
  achievements: string[];
  skills: string[];
}

const Experience = () => {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setIsVisible(true);
        }
      },
      { threshold: 0.1 }
    );

    const element = document.getElementById('experience');
    if (element) {
      observer.observe(element);
    }

    return () => {
      if (element) {
        observer.unobserve(element);
      }
    };
  }, []);
  const experiences: ExperienceItem[] = [
    {
      title: 'Associate Software Engineer',
      organization: 'Cytokinetics',
      period: 'Sep 2025 – Present',
      location: 'South San Francisco, CA',
      achievements: [
        'Building a GxP-compliant multi-agent system with LangChain and AWS for audit trail analysis.',
        'Automated clinical trial data review with Python, eliminating more than 100 hours of manual work per month while meeting HIPAA requirements.',
        'Migrated legacy SAS applications to internally hosted Python tools, cutting infrastructure costs by 20% and runtimes by 30%. The department adopted the new tools.',
      ],
      skills: ['Python', 'LangChain', 'AWS', 'SAS'],
    },
    {
      title: 'Software Engineer Intern',
      organization: 'Cytokinetics',
      period: 'May 2025 – Aug 2025',
      location: 'South San Francisco, CA',
      achievements: [
        'Built an agentic AI dashboard with Python, AWS Bedrock, Lambda, and S3 that reduced biological data analysis latency by more than 80%.',
        'Built an IronPython and JavaScript API backend that generated Spotfire visualizations of complex chemical structures from messy data.',
        'Added PostgreSQL-backed memory to preserve context between users and agents across concurrent sessions.',
      ],
      skills: ['Python', 'AWS Bedrock', 'AWS Lambda', 'Amazon S3', 'IronPython', 'JavaScript', 'Spotfire', 'PostgreSQL'],
    },
    {
      title: 'Machine Learning Lead Associate',
      organization: 'Google Developer Group',
      period: 'Sep 2024 – Dec 2024',
      location: 'Merced, CA',
      achievements: [
        'Deployed a paper trading platform on AWS EC2, RDS, and Lambda to analyze trading habits and provide insights to retail investors.',
        'Led a 25-member machine learning team using Kanban and Jira. Owned the CI/CD pipelines that automated model testing and deployment.',
        'Built an ETL pipeline that fed MySQL market data through Django REST to the Llama API, improving the accuracy of financial advice by 35% across seven metrics.',
      ],
      skills: ['AWS', 'Django REST', 'MySQL', 'Llama API', 'CI/CD', 'Jira'],
    },
    {
      title: 'Associate Software Engineer',
      organization: 'AI & ML SJSU',
      period: 'Sep 2024 – May 2025',
      location: 'San Jose, CA',
      achievements: [
        'Developed TypeScript API endpoints to store and retrieve user data in PostgreSQL.',
        'Built content-sharing and event-publishing interfaces with React and Tailwind CSS.',
      ],
      skills: ['TypeScript', 'PostgreSQL', 'React', 'Tailwind CSS'],
    },
  ];

  return (
    <section id="experience" className="py-12 md:py-16 lg:py-20">
      <div className="container-max section-padding">
        <div className={`backdrop-blur-xl border border-cyan-400/50 rounded-2xl p-6 md:p-8 lg:p-10 backdrop-opacity-90 transition-opacity duration-1000
          ${isVisible ? 'opacity-100' : 'opacity-0'}`}
        >
          {/* Section Header */}
          <div className="text-center mb-12 md:mb-16">
            <h2 className="text-2xl md:text-3xl lg:text-4xl font-bold mb-3 md:mb-4">
              <span className="gradient-text">Experience</span>
            </h2>
          </div>

          <div className="grid lg:grid-cols-2 gap-6 md:gap-8">
            {experiences.map((experience) => (
              <article key={experience.organization + experience.title} className="bg-slate-700/60 p-4 md:p-6 rounded-xl shadow-lg card-hover">
                <div className="flex flex-wrap items-start justify-between gap-2 mb-3 md:mb-4">
                  <div>
                    <h3 className="text-sm md:text-base lg:text-lg font-semibold text-slate-100">
                      {experience.title}
                    </h3>
                    <p className="text-xs md:text-sm lg:text-base text-cyan-400 font-medium">
                      {experience.organization}
                    </p>
                    <p className="text-xs md:text-sm text-slate-300">{experience.location}</p>
                  </div>
                  <span className="text-xs lg:text-sm text-slate-300 bg-slate-600/60 px-2 py-1 rounded-full">
                    {experience.period}
                  </span>
                </div>

                <ul className="list-disc pl-4 space-y-2 text-xs md:text-sm text-slate-300 marker:text-cyan-400">
                  {experience.achievements.map((achievement) => (
                    <li key={achievement}>{achievement}</li>
                  ))}
                </ul>

                <div className="flex flex-wrap gap-1 md:gap-2 mt-3 md:mt-4">
                  {experience.skills.map((skill) => (
                    <span key={skill} className="px-1 md:px-2 py-1 bg-blue-900/30 text-blue-300 text-xs lg:text-sm rounded-full">
                      {skill}
                    </span>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};

export default Experience;
