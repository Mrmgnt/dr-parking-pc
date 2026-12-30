import * as THREE from 'three';
import {
  applyVisualUpgrades,
  createExteriorCarLights,
} from './engine/visualUpgrade.js';
import {
  buildIndonesianVehicle,
  pickIndonesianType,
} from './vehicles/indonesiaFleet.js';
import {
  INDONESIA_ROUTE_MODES,
  buildPgcDewiSartika,
  buildCipondohAlamSutera,
} from './world/indonesiaRoutes.js';

// Expose Three.js and enhancement modules so core.js stays clean & decoupled
window.THREE = THREE;
window.__DRP_MODULES__ = {
  applyVisualUpgrades,
  createExteriorCarLights,
  buildIndonesianVehicle,
  pickIndonesianType,
  INDONESIA_ROUTE_MODES,
  buildPgcDewiSartika,
  buildCipondohAlamSutera,
};

// Boot the core game simulation after modules are registered
import('./game/core.js');

