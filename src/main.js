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
  buildCipondohAlamSutera,
} from './world/indonesiaRoutes.js';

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
  buildCipondohAlamSutera,
};

import('./game/core.js');
