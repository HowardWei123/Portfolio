'use client';

import { useState, useEffect } from 'react';

interface Project {
  id: number;
  title: string;
  description: string;
  technologies: string[];
  githubUrl: string;
  liveUrl?: string;
}

const Projects = () => {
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

    const element = document.getElementById('projects');
    if (element) {
      observer.observe(element);
    }

    return () => {
      if (element) {
        observer.unobserve(element);
      }
    };
  }, []);
  const projects: Project[] = [
    {
      id: 1,
      title: 'Telemetry Driving Style Regression',
      description:
        'Trained four models (Ridge, Random Forest, Multilayer Perceptron, and LSTM) on more than 146,000 Formula 1 corner telemetry samples to predict three measures of driving style across familiar and unseen tracks. The best model, an LSTM, achieved a test mean absolute error of 0.0259.',
      technologies: ['Python', 'GCP', 'PyTorch', 'XGBoost', 'Pandas', 'NumPy', 'Matplotlib'],
      githubUrl: 'https://github.com/HowardWei123/f1-telemetry-ml',
    },
    {
      id: 2,
      title: 'SpotlightAI',
      description:
        'Coordinated development of a restaurant recommendation system that uses reviews and the user’s location. Built a ChromaDB-backed retrieval-augmented generation (RAG) pipeline that made search and recommendations five times as accurate.',
      technologies: ['Python', 'GCP', 'ChromaDB', 'FastAPI', 'Postman', 'GeoPy', 'PostgreSQL', 'Streamlit'],
      githubUrl: 'https://github.com/zayba5/Spotlight-AI',
    },
    {
      id: 3,
      title: 'EmotionAI',
      description:
        'A computer-vision application that detects facial expressions from a live webcam feed using PyTorch and OpenCV, with a Streamlit interface for demos and experimentation.',
      technologies: ['Python', 'PyTorch', 'OpenCV', 'Pandas', 'Matplotlib', 'Streamlit'],
      githubUrl: 'https://github.com/HowardWei123/EmotionAI',
    },
    {
      id: 4,
      title: 'ByTech',
      description:
        'A full-stack online classroom where programming instructors can create lessons and manage student data, built with Next.js and Firebase.',
      technologies: ['Next.js', 'Tailwind CSS', 'TypeScript', 'Firebase', 'Pyodide', 'Agile', 'Vercel'],
      githubUrl: 'https://github.com/Teddygat0r/dualhacks',
      liveUrl: 'https://dualhacks.vercel.app',
    },
  ];

  return (
    <section id="projects" className="py-12 md:py-16 lg:py-20">
      <div className="container-max section-padding">
        <div className={`backdrop-blur-xl border border-cyan-400/50 rounded-2xl p-6 md:p-8 lg:p-10 backdrop-opacity-90 transition-opacity duration-1000
          ${isVisible ? 'opacity-100' : 'opacity-0'}`}
        >
          {/* Section Header */}
          <div className="text-center mb-12 md:mb-16">
            <h2 className="text-2xl md:text-3xl lg:text-4xl font-bold mb-3 md:mb-4">
              <span className="gradient-text">Featured Projects</span>
            </h2>
          </div>

          {/* Featured Projects */}
          <div className="mb-12 md:mb-16">
            <div className="grid lg:grid-cols-2 gap-6 md:gap-8">
              {projects.map((project) => (
                <article key={project.id} className="flex flex-col bg-slate-700/60 rounded-xl shadow-lg p-4 md:p-6 card-hover">
                  <h3 className="text-base md:text-lg font-semibold text-slate-100 mb-2 md:mb-3">
                    {project.title}
                  </h3>
                  <p className="text-xs md:text-sm text-slate-300 mb-3 md:mb-4 leading-relaxed">
                    {project.description}
                  </p>
                  <div className="flex flex-wrap gap-1 md:gap-2 mb-4 md:mb-6">
                    {project.technologies.map((tech) => (
                      <span
                        key={tech}
                        className="px-1 md:px-2 py-1 bg-blue-900/30 text-blue-300 text-xs rounded-full"
                      >
                        {tech}
                      </span>
                    ))}
                  </div>
                  <div className="flex gap-3 md:gap-4 mt-auto">
                    <a
                      href={project.githubUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 bg-slate-700/60 text-white border border-slate-200 text-center py-2 px-4 text-sm md:text-base rounded-lg hover:bg-slate-200 hover:text-slate-900 transition-colors"
                    >
                      View Code
                    </a>
                    {project.liveUrl && (
                      <a
                        href={project.liveUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 bg-blue-600/50 text-white text-center py-2 px-4 text-sm md:text-base rounded-lg hover:bg-blue-700 transition-colors"
                      >
                        Live Demo
                      </a>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </div>

          {/* Call to Action */}
          <div className="text-center mt-12 md:mt-16">
            <p className="text-xs md:text-sm lg:text-base text-slate-300 mb-4 md:mb-6">
              Interested in working together or want to see more of my work?
            </p>
            <a
              href="https://github.com/HowardWei123"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 bg-slate-700/60 text-white px-6 py-2 md:px-8 md:py-3 text-sm md:text-base rounded-lg hover:bg-slate-600 transition-colors"
            >
              <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                <path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z"/>
              </svg>
              View More on GitHub
            </a>
          </div>
        </div>
      </div>
    </section>
  );
};

export default Projects;
