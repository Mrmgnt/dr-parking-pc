import * as THREE from 'three';
import {
  applyVisualUpgrades,
  createExteriorCarLights,
} from './engine/visualUpgrade.js';
import { createPostProcessPipeline } from './engine/postProcess.js';
import { createPlanarReflectionManager } from './engine/planarReflection.js';
import { createVolumetricLightManager } from './engine/volumetricLights.js';
import { createGraphicsInspector } from './engine/graphicsInspector.js';
import { enhancePovCockpit } from './vehicles/povCockpitUpgrade.js';
import {
  buildIndonesianVehicle,
  pickIndonesianType,
  updateVehicleLOD,
  loadGlbPrototype,
} from './vehicles/indonesiaFleet.js';
import { upgradeAllLegacyMaps } from './world/legacyMapsUpgrade.js';
import {
  INDONESIA_ROUTE_MODES,
  buildPgcDewiSartika,
  buildCipondohTangcity,
} from './world/indonesiaRoutes.js';
import {
  LOOP_LEN,
  UNIFIED_CITY_MODES,
  buildUnifiedLoopCity,
  projectToLoop,
  sampleLoop,
  loopDeltaS,
  loopPointAt,
  roadHalfWidthAtS,
  isInAlleySector,
  getDistrictNameAt,
} from './world/unifiedCity.js';
import { createCrashPhysicsController } from './physics/crashPhysics.js';
import { createStreetAudioManager } from './audio/streetAudio.js';
import { createMinimapController } from './ui/minimap.js';
import { createMenuBgmController } from './audio/menuBgm.js';

window.THREE = THREE;
window.__DRP_MODULES__ = {
  applyVisualUpgrades,
  createExteriorCarLights,
  createPostProcessPipeline,
  createPlanarReflectionManager,
  createVolumetricLightManager,
  createGraphicsInspector,
  enhancePovCockpit,
  upgradeAllLegacyMaps,
  buildIndonesianVehicle,
  pickIndonesianType,
  updateVehicleLOD,
  loadGlbPrototype,
  INDONESIA_ROUTE_MODES,
  buildPgcDewiSartika,
  buildCipondohTangcity,
  LOOP_LEN,
  UNIFIED_CITY_MODES,
  buildUnifiedLoopCity,
  projectToLoop,
  sampleLoop,
  loopDeltaS,
  loopPointAt,
  roadHalfWidthAtS,
  isInAlleySector,
  getDistrictNameAt,
  createCrashPhysicsController,
  createStreetAudioManager,
  createMinimapController,
  createMenuBgmController,
};

import('./game/core.js');
