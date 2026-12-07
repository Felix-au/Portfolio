import React, { useState } from 'react';
import { GlbCanvasViewer } from '../components/3d/GlbCanvasViewer';
import { Box, Eye, Grid, Maximize2, RotateCw } from 'lucide-react';
import styles from './ModelViewerPage3D.module.css';

interface GlbModelItem {
  id: string;
  name: string;
  url: string;
  category: string;
}

const GLB_MODELS: GlbModelItem[] = [
  { id: 'black-metal', name: 'Black Metal', url: '/models/model-black-metal.glb', category: 'Dark Finish' },
  { id: 'black-rugged', name: 'Black Rugged', url: '/models/model-black-rugged.glb', category: 'Textured' },
  { id: 'black-smooth', name: 'Black Smooth', url: '/models/model-black-smooth.glb', category: 'Minimal' },
  { id: 'brushed-steel', name: 'Brushed Steel', url: '/models/model-brushed-steel.glb', category: 'Metallic' },
  { id: 'copper-metal', name: 'Copper Metal', url: '/models/model-copper-metal.glb', category: 'Warm Tone' },
  { id: 'gold-metal', name: 'Gold Metal', url: '/models/model-gold-metal.glb', category: 'Premium' },
  { id: 'gunmetal', name: 'Gunmetal', url: '/models/model-gunmetal.glb', category: 'Dark Finish' },
  { id: 'midnight-blue', name: 'Midnight Blue', url: '/models/model-midnight-blue-metal.glb', category: 'Color Tint' },
  { id: 'rose-gold', name: 'Rose Gold', url: '/models/model-rose-gold-metal.glb', category: 'Premium' },
  { id: 'silver-metal', name: 'Silver Metal', url: '/models/model-silver-metal.glb', category: 'Metallic' },
  { id: 'white-metal', name: 'White Metal', url: '/models/model-white-metal.glb', category: 'Light Finish' },
];

export const ModelViewerPage3D: React.FC = () => {
  const [selectedModelId, setSelectedModelId] = useState<string>('black-smooth');
  const [viewMode, setViewMode] = useState<'single' | 'grid'>('single');
  const [autoRotate, setAutoRotate] = useState(true);
  const [wireframe, setWireframe] = useState(false);

  const selectedModel = GLB_MODELS.find((m) => m.id === selectedModelId) || GLB_MODELS[0];

  return (
    <div className={styles.pageShell}>
      <header className={styles.header}>
        <h1 className={styles.title}>3D Model Laboratory</h1>
        <p className={styles.subtitle}>
          Experimental testbed for 11 GLB models with cursor-responsive mouse tracking and theme-adaptive lighting.
        </p>
      </header>

      {/* Toolbar Controls */}
      <div className={styles.controlsBar}>
        <div className={styles.controlGroup}>
          <Box size={18} style={{ color: 'var(--accent, #00e5ff)' }} />
          <span className={styles.controlLabel}>Select Model:</span>
          <select
            className={styles.select}
            value={selectedModelId}
            onChange={(e) => setSelectedModelId(e.target.value)}
          >
            {GLB_MODELS.map((model) => (
              <option key={model.id} value={model.id}>
                {model.name} ({model.category})
              </option>
            ))}
          </select>
        </div>

        <div className={styles.controlGroup}>
          <button
            className={`${styles.toggleBtn} ${viewMode === 'single' ? styles.toggleBtnActive : ''}`}
            onClick={() => setViewMode('single')}
          >
            <Maximize2 size={15} />
            Single Stage
          </button>
          <button
            className={`${styles.toggleBtn} ${viewMode === 'grid' ? styles.toggleBtnActive : ''}`}
            onClick={() => setViewMode('grid')}
          >
            <Grid size={15} />
            All 11 Grid
          </button>
          <button
            className={`${styles.toggleBtn} ${autoRotate ? styles.toggleBtnActive : ''}`}
            onClick={() => setAutoRotate(!autoRotate)}
          >
            <RotateCw size={15} />
            Auto Rotate
          </button>
          <button
            className={`${styles.toggleBtn} ${wireframe ? styles.toggleBtnActive : ''}`}
            onClick={() => setWireframe(!wireframe)}
          >
            <Eye size={15} />
            Wireframe
          </button>
        </div>
      </div>

      {/* Single Stage View */}
      {viewMode === 'single' ? (
        <div className={styles.singleStage}>
          <GlbCanvasViewer
            modelUrl={selectedModel.url}
            modelName={selectedModel.name}
            autoRotate={autoRotate}
            wireframe={wireframe}
          />
          <div className={styles.modelBadge}>
            <Box size={16} />
            <span>{selectedModel.name}</span>
            <span style={{ opacity: 0.6, fontSize: '0.75rem' }}>— {selectedModel.category}</span>
          </div>
        </div>
      ) : (
        /* Compare All 16 Models Grid View */
        <div className={styles.gridContainer}>
          {GLB_MODELS.map((model) => (
            <div
              key={model.id}
              className={`${styles.gridCard} ${model.id === selectedModelId ? styles.gridCardActive : ''}`}
              onClick={() => {
                setSelectedModelId(model.id);
                setViewMode('single');
              }}
            >
              <GlbCanvasViewer
                modelUrl={model.url}
                modelName={model.name}
                autoRotate={autoRotate}
                wireframe={wireframe}
                scaleModifier={0.85}
              />
              <div className={styles.gridCardTitle}>{model.name}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
