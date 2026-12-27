import { DefaultLoadingManager } from 'three';
import { fileUrl } from './download';

// Every loader of three.js then reads the downloaded file. Code that calls fetch() itself asks fileUrl().
DefaultLoadingManager.setURLModifier(fileUrl);
