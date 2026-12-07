import React, { useState, useEffect } from 'react';
import { IntroLoader } from './components/loader/IntroLoader';
import { FlashOverlay } from './components/loader/FlashOverlay';
import { DisplacementSphere } from './components/background/DisplacementSphere';
import { ThemeToggle } from './components/ui/ThemeToggle';
import { Navbar } from './components/layout/Navbar';
import { HeroIntro } from './components/home/HeroIntro';
import { useTheme } from './context/ThemeContext';
import {
  ProjectsSection,
  ResumeSection,
  SkillsSection,
  ContactSection,
} from './components/sections/PlaceholderSections';
import { ExperienceSection } from './components/sections/ExperienceSection';
import { ModelViewerPage3D } from './pages/ModelViewerPage3D';
import { BatthakPage } from './pages/BatthakPage';

export const App: React.FC = () => {
  const { theme } = useTheme();
  const isInitialBatthak =
    typeof window !== 'undefined' &&
    (window.location.pathname === '/batthak' ||
      window.location.pathname.startsWith('/batthak/') ||
      window.location.hash === '#batthak');
  const [loading, setLoading] = useState(!isInitialBatthak);
  const [showBg, setShowBg] = useState(isInitialBatthak);
  const [is3DMode, setIs3DMode] = useState(false);
  const [isBatthakMode, setIsBatthakMode] = useState(isInitialBatthak);

  useEffect(() => {
    const checkRoutes = () => {
      const path = window.location.pathname;
      const hash = window.location.hash;
      setIs3DMode(path === '/3d' || path.startsWith('/3d') || hash === '#3d');
      setIsBatthakMode(path === '/batthak' || path.startsWith('/batthak/') || hash === '#batthak');
    };

    checkRoutes();
    window.addEventListener('popstate', checkRoutes);
    window.addEventListener('hashchange', checkRoutes);

    return () => {
      window.removeEventListener('popstate', checkRoutes);
      window.removeEventListener('hashchange', checkRoutes);
    };
  }, []);

  useEffect(() => {
    if (!loading) {
      const timer = setTimeout(() => setShowBg(true), 100);
      return () => clearTimeout(timer);
    }
  }, [loading]);

  return (
    <>
      {loading ? (
        <IntroLoader onFinishLoading={() => setLoading(false)} />
      ) : (
        <>
          <FlashOverlay key={theme} />
          <ThemeToggle />
          <Navbar />
        </>
      )}

      <div
        id="app-root"
        style={{
          minHeight: '100vh',
          backgroundColor: 'var(--bg-color)',
          color: 'var(--text-color)',
          position: 'relative',
          transition: 'background-color 0.4s ease, color 0.4s ease',
        }}
      >
        {/* 3D WebGL Displacement Sphere Background ("flower") */}
        <DisplacementSphere isVisible={showBg} />

        {/* Hero Section & Page Sections OR 3D Model Inspector OR Batthak Studio */}
        {showBg && (
          isBatthakMode ? (
            <BatthakPage />
          ) : is3DMode ? (
            <ModelViewerPage3D />
          ) : (
            <>
              <HeroIntro />
              <ProjectsSection />
              <SkillsSection />
              <ExperienceSection />
              <ContactSection />
              <ResumeSection />
            </>
          )
        )}
      </div>
    </>
  );
};

export default App;
