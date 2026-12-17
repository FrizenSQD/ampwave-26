/**
 * Authentic 10-band Winamp 2.x ISO graphic equalizer model, presets,
 * gain math, and response curve helper.
 */

export const EQ_BAND_FREQUENCIES = [
  60,
  170,
  310,
  600,
  1000,
  3000,
  6000,
  12000,
  14000,
  16000,
]         ;

export const EQ_BAND_LABELS = [
  '60',
  '170',
  '310',
  '600',
  '1K',
  '3K',
  '6K',
  '12K',
  '14K',
  '16K',
]         ;

export const EQ_MIN_DB = -12;
export const EQ_MAX_DB = 12;
export const EQ_DEFAULT_Q = 1.41;

                                                                

                           
                      
                        
                            
                            
           
           
           
           
           
           
           
           
           
           
    
 

                          
                            
                            
                                    
                                  
 

                             
                     
                     
 

export const EQ_PRESETS                      = [
  {
    id: 'flat',
    name: 'Flat',
    preampDb: 0,
    bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  {
    id: 'classic-rock',
    name: 'Classic Rock',
    preampDb: 0,
    bands: [4.5, 3, -2.5, -4, -1.5, 2.5, 5, 6.5, 6.5, 6.5],
  },
  {
    id: 'techno',
    name: 'Techno',
    preampDb: -0.5,
    bands: [5, 3.5, 0, -3.5, -3, 0, 4.5, 6, 6, 5.5],
  },
  {
    id: 'synthwave-2026',
    name: 'Synthwave 2026',
    preampDb: 0.5,
    bands: [5.5, 4, 1.5, -2, -1, 2, 4.5, 6, 5, 4],
  },
  {
    id: 'bass-boost',
    name: 'Bass Boost',
    preampDb: -1.5,
    bands: [8, 6.5, 4, 1, 0, 0, 0, 0, 0, 0],
  },
  {
    id: 'vocal-presence',
    name: 'Vocal Presence',
    preampDb: 0,
    bands: [-2.5, -2, -1, 1.5, 4.5, 5.5, 4, 1.5, 0, -1],
  },
  {
    id: 'club',
    name: 'Club',
    preampDb: 0,
    bands: [0, 0, 4.5, 3.5, 3.5, 3.5, 2, 0, 0, 0],
  },
  {
    id: 'laptop-speakers',
    name: 'Laptop Speakers',
    preampDb: 1,
    bands: [3.5, 5, 3, -1, -2, 1.5, 3.5, 5, 6, 5.5],
  },
]         ;

const EQ_STORAGE_KEY = 'ampwave26.eq.v1';

/**
 * Clamp a decibel value into the classic Winamp [-12 dB, +12 dB] range.
 */
export function clampDb(db        )         {
  if (!Number.isFinite(db)) {
    return 0;
  }
  if (db < EQ_MIN_DB) {
    return EQ_MIN_DB;
  }
  if (db > EQ_MAX_DB) {
    return EQ_MAX_DB;
  }
  return Math.round(db * 10) / 10;
}

/**
 * Convert decibels to linear amplitude gain: 10^(dB / 20).
 */
export function dbToLinearGain(db        )         {
  const safeDb = clampDb(db);
  return Math.pow(10, safeDb / 20);
}

/**
 * Convert linear amplitude gain back into clamped decibels.
 */
export function linearGainToDb(gain        )         {
  if (!Number.isFinite(gain) || gain <= 0) {
    return EQ_MIN_DB;
  }
  return clampDb(20 * Math.log10(gain));
}

/**
 * Select Web Audio BiquadFilterNode type for each of the 10 bands.
 */
export function getFilterTypeForBand(bandIndex        )               {
  if (bandIndex <= 0) {
    return 'lowshelf';
  }
  if (bandIndex >= EQ_BAND_FREQUENCIES.length - 1) {
    return 'highshelf';
  }
  return 'peaking';
}

export function getPresetById(presetId        )                       {
  return EQ_PRESETS.find((preset) => preset.id === presetId);
}

export function createDefaultEqState()          {
  const flat = EQ_PRESETS[0] ;
  return {
    enabled: true,
    preampDb: flat.preampDb,
    bands: [...flat.bands],
    activePresetId: flat.id,
  };
}

export function applyPreset(state         , presetId        )          {
  const preset = getPresetById(presetId);
  if (!preset) {
    return state;
  }
  return {
    ...state,
    preampDb: clampDb(preset.preampDb),
    bands: preset.bands.map((db) => clampDb(db)),
    activePresetId: preset.id,
  };
}

export function setBandGain(state         , bandIndex        , db        )          {
  if (!Number.isInteger(bandIndex) || bandIndex < 0 || bandIndex >= EQ_BAND_FREQUENCIES.length) {
    return state;
  }
  const nextBands = [...state.bands];
  nextBands[bandIndex] = clampDb(db);
  return {
    ...state,
    bands: nextBands,
    activePresetId: 'custom',
  };
}

export function setPreampGain(state         , db        )          {
  return {
    ...state,
    preampDb: clampDb(db),
    activePresetId: 'custom',
  };
}

export function setEqEnabled(state         , enabled         )          {
  return {
    ...state,
    enabled,
  };
}

export function resetEqState(state         )          {
  return {
    ...applyPreset(state, 'flat'),
  };
}

/**
 * Compute normalized visual curve points for the classic Winamp EQ mini-graph.
 */
export function computeEqCurvePoints(
  bands                   ,
  preampDb        ,
  width        ,
  height        ,
  padding = 6,
)               {
  const count = Math.max(1, bands.length);
  const usableWidth = Math.max(1, width - padding * 2);
  const usableHeight = Math.max(1, height - padding * 2);
  const effectivePreamp = clampDb(preampDb) * 0.35;

  const points               = [];
  for (let i = 0; i < count; i++) {
    const bandDb = clampDb((bands[i] ?? 0) + effectivePreamp);
    const normX = count === 1 ? 0.5 : i / (count - 1);
    const normY = 1 - (bandDb - EQ_MIN_DB) / (EQ_MAX_DB - EQ_MIN_DB);
    points.push({
      x: padding + normX * usableWidth,
      y: padding + normY * usableHeight,
    });
  }
  return points;
}

                              
                                      
                                            
 

export function saveEqState(state         , storage                    )       {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(EQ_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota/private-browsing storage errors.
  }
}

export function loadEqState(storage                    )          {
  const fallback = createDefaultEqState();
  if (!storage) {
    return fallback;
  }
  try {
    const raw = storage.getItem(EQ_STORAGE_KEY);
    if (!raw) {
      return fallback;
    }
    const parsed = JSON.parse(raw)                    ;
    if (!Array.isArray(parsed.bands) || parsed.bands.length !== EQ_BAND_FREQUENCIES.length) {
      return fallback;
    }
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
      preampDb: clampDb(typeof parsed.preampDb === 'number' ? parsed.preampDb : 0),
      bands: parsed.bands.map((value) => clampDb(typeof value === 'number' ? value : 0)),
      activePresetId: typeof parsed.activePresetId === 'string' ? parsed.activePresetId : 'custom',
    };
  } catch {
    return fallback;
  }
}
