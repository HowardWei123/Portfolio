'use client';

import Image from 'next/image';
import { useState, useEffect } from 'react';

interface Skill {
  name: string;
  icon: string;
}

const Skills = () => {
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

    const element = document.getElementById('skills');
    if (element) {
      observer.observe(element);
    }

    return () => {
      if (element) {
        observer.unobserve(element);
      }
    };
  }, []);

  const skillGroups: { title: string; color: string; skills: Skill[] }[] = [
    {
      title: 'Programming Languages',
      color: 'from-blue-500 to-blue-600',
      skills: [
        { name: 'Python', icon: '/icons/icons8-python.svg' },
        { name: 'TypeScript', icon: '/icons/icons8-typescript.svg' },
        { name: 'JavaScript', icon: '/icons/icons8-javascript.svg' },
        { name: 'Java', icon: '/icons/icons8-java.svg' },
        { name: 'C', icon: '/icons/c.svg' },
        { name: 'C++', icon: '/icons/cpp.svg' },
        { name: 'MATLAB', icon: '/icons/matlab.svg' },
        { name: 'R', icon: '/icons/r.svg' },
        { name: 'SQL', icon: '/icons/sql.svg' },
        { name: 'Bash', icon: '/icons/bash-icon-svgrepo-com.svg' },
      ],
    },
    {
      title: 'Frameworks & Libraries',
      color: 'from-emerald-500 to-emerald-600',
      skills: [
        { name: 'LangChain', icon: '/icons/langchain.svg' },
        { name: 'CrewAI', icon: '/icons/crewai-color.svg' },
        { name: 'PyTorch', icon: '/icons/pytorch.svg' },
        { name: 'TensorFlow', icon: '/icons/TensorFlow.svg' },
        { name: 'Streamlit', icon: '/icons/streamlit.svg' },
        { name: 'Django', icon: '/icons/django.svg' },
        { name: 'React', icon: '/icons/icons8-react-native.svg' },
        { name: 'Node.js', icon: '/icons/nodejs.svg' },
        { name: 'FastAPI', icon: '/icons/FastAPI.svg' },
      ],
    },
    {
      title: 'Tools & Platforms',
      color: 'from-purple-500 to-purple-600',
      skills: [
        { name: 'AWS', icon: '/icons/aws.svg' },
        { name: 'Google Cloud Platform', icon: '/icons/gcp.svg' },
        { name: 'Azure', icon: '/icons/azure.svg' },
        { name: 'Git', icon: '/icons/icons8-git.svg' },
        { name: 'Codex', icon: '/icons/codex-icon.svg' },
        { name: 'Docker', icon: '/icons/docker.svg' },
        { name: 'Kubernetes', icon: '/icons/kubernetes-svgrepo-com.svg' },
        { name: 'PostgreSQL', icon: '/icons/postgresql.svg' },
        { name: 'MySQL', icon: '/icons/mysql.svg' },
        { name: 'Firebase', icon: '/icons/firebase.svg' },
        { name: 'Postman', icon: '/icons/postman.svg' },
      ],
    },
  ];

  return (
    <section id="skills" className="py-12 md:py-16 lg:py-20">
      <div className="container-max section-padding">
        <div className={`backdrop-blur-xl border border-cyan-400/50 rounded-2xl p-6 md:p-8 lg:p-10 backdrop-opacity-90 transition-opacity duration-1000
          ${isVisible ? 'opacity-100' : 'opacity-0'}`}
        >
          {/* Section Header */}
          <div className="text-center mb-12 md:mb-16">
            <h2 className="text-2xl md:text-3xl lg:text-4xl font-bold mb-3 md:mb-4">
              <span className="gradient-text">Skills & Expertise</span>
            </h2>
          </div>

          <div className="space-y-8 md:space-y-12">
            {skillGroups.map(({ title, color, skills }) => (
              <div key={title} className="space-y-4 md:space-y-6">
                <h3 className="text-lg md:text-xl font-semibold text-slate-100 flex items-center">
                  <span className={`w-1 h-8 bg-gradient-to-b ${color} rounded-full mr-3 md:mr-4`}></span>
                  {title}
                </h3>

                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2 md:gap-4">
                  {skills.map((skill) => (
                    <div
                      key={skill.name}
                      className="flex items-center gap-2 md:gap-3 min-h-12 p-2 md:p-4 bg-slate-700/60 rounded-lg shadow-sm hover:shadow-md transition-all duration-300 hover:-translate-y-1 border border-slate-600"
                    >
                      <Image
                        src={skill.icon}
                        alt=""
                        width={32}
                        height={32}
                        className="w-6 h-6 md:w-8 md:h-8 shrink-0"
                      />
                      <span className="font-medium text-slate-100 text-xs md:text-sm lg:text-base">
                        {skill.name}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};

export default Skills;
