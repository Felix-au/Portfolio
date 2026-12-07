import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three-stdlib';
import { useTheme } from '../../context/ThemeContext';

interface GlbCanvasViewerProps {
  modelUrl: string;
  modelName: string;
  autoRotate?: boolean;
  wireframe?: boolean;
  scaleModifier?: number;
  className?: string;
  style?: React.CSSProperties;
}

export const GlbCanvasViewer: React.FC<GlbCanvasViewerProps> = ({
  modelUrl,
  modelName,
  autoRotate = false,
  wireframe = false,
  scaleModifier = 1,
  className,
  style,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const { theme } = useTheme();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // References for animation frame & Three.js instances
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const modelGroupRef = useRef<THREE.Group | null>(null);
  const loadedMeshRef = useRef<THREE.Object3D | null>(null);

  // Mouse tracking targets for smooth lerp
  const mouseTargetRef = useRef({ x: 0, y: 0 });
  const mouseCurrentRef = useRef({ x: 0, y: 0 });
  const isHoveredRef = useRef(false);

  // 1. Setup Three.js Scene, Camera, Renderer & Mouse Listeners
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = container.clientWidth || 400;
    const height = container.clientHeight || 400;

    // Scene
    const scene = new THREE.Scene();
    sceneRef.current = scene;

    // Camera
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 1000);
    camera.position.set(0, 0, 8);
    cameraRef.current = camera;

    // Renderer
    const renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = theme === 'light' ? 1.2 : 1.4;
    rendererRef.current = renderer;

    container.appendChild(renderer.domElement);

    // Group to hold loaded GLB model
    const modelGroup = new THREE.Group();
    scene.add(modelGroup);
    modelGroupRef.current = modelGroup;

    // Lights
    const ambientLight = new THREE.AmbientLight(
      theme === 'light' ? 0xffffff : 0xe0e7ff,
      theme === 'light' ? 1.4 : 1.8
    );
    ambientLight.name = 'ambientLight';
    scene.add(ambientLight);

    const mainLight = new THREE.DirectionalLight(
      theme === 'light' ? 0xffffff : 0x00e5ff,
      theme === 'light' ? 2.2 : 2.8
    );
    mainLight.position.set(5, 8, 5);
    mainLight.name = 'mainLight';
    scene.add(mainLight);

    const fillLight = new THREE.DirectionalLight(
      theme === 'light' ? 0x60a5fa : 0xa78bfa,
      theme === 'light' ? 1.2 : 1.6
    );
    fillLight.position.set(-5, -3, -4);
    fillLight.name = 'fillLight';
    scene.add(fillLight);

    const rimLight = new THREE.PointLight(
      theme === 'light' ? 0x38bdf8 : 0x00e5ff,
      theme === 'light' ? 2.0 : 3.5,
      20
    );
    rimLight.position.set(0, 4, -5);
    rimLight.name = 'rimLight';
    scene.add(rimLight);

    // Mouse Move Handlers for Cursor Responsiveness
    const handleMouseMove = (e: MouseEvent) => {
      const rect = container.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const y = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
      mouseTargetRef.current = { x, y };
    };

    const handleMouseEnter = () => {
      isHoveredRef.current = true;
    };

    const handleMouseLeave = () => {
      isHoveredRef.current = false;
      mouseTargetRef.current = { x: 0, y: 0 };
    };

    container.addEventListener('mousemove', handleMouseMove);
    container.addEventListener('mouseenter', handleMouseEnter);
    container.addEventListener('mouseleave', handleMouseLeave);

    // Window Resize Listener
    const handleResize = () => {
      if (!container || !renderer || !camera) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    window.addEventListener('resize', handleResize);

    // Animation Loop
    let animationFrameId: number;
    const animate = () => {
      animationFrameId = requestAnimationFrame(animate);

      // Lerp mouse coordinates for smooth fluid rotation
      mouseCurrentRef.current.x += (mouseTargetRef.current.x - mouseCurrentRef.current.x) * 0.08;
      mouseCurrentRef.current.y += (mouseTargetRef.current.y - mouseCurrentRef.current.y) * 0.08;

      if (modelGroupRef.current) {
        // Cursor-responsive rotation
        const targetRotY = mouseCurrentRef.current.x * 0.65;
        const targetRotX = -mouseCurrentRef.current.y * 0.45;

        if (autoRotate) {
          modelGroupRef.current.rotation.y += 0.008;
          modelGroupRef.current.rotation.x = targetRotX;
        } else {
          modelGroupRef.current.rotation.y += (targetRotY - modelGroupRef.current.rotation.y) * 0.1;
          modelGroupRef.current.rotation.x += (targetRotX - modelGroupRef.current.rotation.x) * 0.1;
        }
      }

      if (rendererRef.current && sceneRef.current && cameraRef.current) {
        rendererRef.current.render(sceneRef.current, cameraRef.current);
      }
    };

    animate();

    // Clean up Three.js resources on unmount
    return () => {
      cancelAnimationFrame(animationFrameId);
      window.removeEventListener('resize', handleResize);
      container.removeEventListener('mousemove', handleMouseMove);
      container.removeEventListener('mouseenter', handleMouseEnter);
      container.removeEventListener('mouseleave', handleMouseLeave);

      if (rendererRef.current && rendererRef.current.domElement) {
        container.removeChild(rendererRef.current.domElement);
        rendererRef.current.dispose();
      }
    };
  }, [autoRotate]);

  // 2. Dynamic Lighting Update when Theme Changes
  useEffect(() => {
    const scene = sceneRef.current;
    const renderer = rendererRef.current;
    if (!scene || !renderer) return;

    renderer.toneMappingExposure = theme === 'light' ? 1.2 : 1.4;

    const ambientLight = scene.getObjectByName('ambientLight') as THREE.AmbientLight;
    if (ambientLight) {
      ambientLight.color.setHex(theme === 'light' ? 0xffffff : 0xe0e7ff);
      ambientLight.intensity = theme === 'light' ? 1.4 : 1.8;
    }

    const mainLight = scene.getObjectByName('mainLight') as THREE.DirectionalLight;
    if (mainLight) {
      mainLight.color.setHex(theme === 'light' ? 0xffffff : 0x00e5ff);
      mainLight.intensity = theme === 'light' ? 2.2 : 2.8;
    }
  }, [theme]);

  // 3. Load GLB Model File
  useEffect(() => {
    if (!modelGroupRef.current) return;

    setLoading(true);
    setError(null);

    const loader = new GLTFLoader();

    loader.load(
      modelUrl,
      (gltf) => {
        const group = modelGroupRef.current;
        if (!group) return;

        // Remove old mesh if any
        if (loadedMeshRef.current) {
          group.remove(loadedMeshRef.current);
          loadedMeshRef.current = null;
        }

        const model = gltf.scene;

        // Auto center and scale model dynamically
        const box = new THREE.Box3().setFromObject(model);
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        const maxDim = Math.max(size.x, size.y, size.z);

        // Center geometry
        model.position.x = -center.x;
        model.position.y = -center.y;
        model.position.z = -center.z;

        // Normalize scale to fit nicely in 3D viewport
        const targetScale = (3.5 / (maxDim || 1)) * scaleModifier;
        group.scale.set(targetScale, targetScale, targetScale);

        // Traverse mesh materials for wireframe toggle or shadow setup
        model.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const mesh = child as THREE.Mesh;
            mesh.castShadow = true;
            mesh.receiveShadow = true;

            if (mesh.material) {
              if (Array.isArray(mesh.material)) {
                mesh.material.forEach((mat) => {
                  if ('wireframe' in mat) {
                    (mat as THREE.MeshStandardMaterial).wireframe = wireframe;
                  }
                });
              } else if ('wireframe' in mesh.material) {
                (mesh.material as THREE.MeshStandardMaterial).wireframe = wireframe;
              }
            }
          }
        });

        group.add(model);
        loadedMeshRef.current = model;
        setLoading(false);
      },
      undefined,
      (err) => {
        console.error(`Error loading model ${modelName} from ${modelUrl}:`, err);
        setError(`Failed to load ${modelName}`);
        setLoading(false);
      }
    );
  }, [modelUrl, modelName, wireframe, scaleModifier]);

  return (
    <div
      ref={containerRef}
      className={className}
      style={{
        width: '100%',
        height: '100%',
        position: 'relative',
        cursor: 'grab',
        overflow: 'hidden',
        ...style,
      }}
    >
      {loading && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'rgba(0, 0, 0, 0.2)',
            WebkitBackdropFilter: 'blur(4px)',
            backdropFilter: 'blur(4px)',
            color: 'var(--accent, #00e5ff)',
            fontSize: '0.9rem',
            fontWeight: 600,
            letterSpacing: '0.05em',
            zIndex: 10,
          }}
        >
          Loading {modelName}...
        </div>
      )}
      {error && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#ef4444',
            fontSize: '0.85rem',
            padding: '1rem',
            textAlign: 'center',
            zIndex: 10,
          }}
        >
          {error}
        </div>
      )}
    </div>
  );
};
