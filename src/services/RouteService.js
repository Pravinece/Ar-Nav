import { getDirectionFromManeuver, getInstructionText } from '../utils/maneuverMapping'

// ─── OSRM Routing (commented out — kept for reference) ─────────────────────
// export const getRouteWithSteps = async (source, dest) => {
//   const url = `${import.meta.env.VITE_OSRM_API}/foot/${source.lng},${source.lat};${dest.lng},${dest.lat}?overview=full&geometries=geojson&steps=true&annotations=distance,duration`
//   
//   try {
//     const response = await fetch(url)
//     const data = await response.json()
//     
//     if (data.routes && data.routes[0]) {
//       const route = data.routes[0]
//       const steps = extractSteps(route)
//       const snappedStart = route.geometry.coordinates[0]
//
//       return {
//         distance:    route.distance,
//         duration:    route.duration,
//         coordinates: route.geometry.coordinates,
//         steps:       steps,
//         snappedStart: { lng: snappedStart[0], lat: snappedStart[1] }
//       }
//     }
//   } catch (error) {
//     console.error('Routing error:', error)
//     return null
//   }
// }
//
// const extractSteps = (route) => {
//   const steps = []
//   
//   if (route.legs) {
//     route.legs.forEach((leg, legIndex) => {
//       if (leg.steps) {
//         leg.steps.forEach((step, stepIndex) => {
//           const direction = getDirectionFromManeuver(step.maneuver)
//           const instruction = getInstructionText(step.maneuver, step.name)
//           
//           steps.push({
//             id: `${legIndex}-${stepIndex}`,
//             distance: step.distance,
//             duration: step.duration,
//             instruction: instruction,
//             direction: direction,
//             coordinates: step.geometry.coordinates,
//             bearing: step.maneuver?.bearing_after || 0,
//             maneuver: step.maneuver,
//             name: step.name || '',
//             driving_side: step.driving_side || 'right',
//             mode: step.mode || 'walking'
//           })
//         })
//       }
//     })
//   }
//   
//   return steps
// }

// ─── Valhalla Routing ──────────────────────────────────────────────────────

// Decode Valhalla's encoded polyline (precision 6)
const decodePolyline = (encoded, precision = 6) => {
  const factor = Math.pow(10, precision)
  const coords = []
  let index = 0, lat = 0, lng = 0

  while (index < encoded.length) {
    let shift = 0, result = 0, byte
    do {
      byte = encoded.charCodeAt(index++) - 63
      result |= (byte & 0x1f) << shift
      shift += 5
    } while (byte >= 0x20)
    lat += (result & 1) ? ~(result >> 1) : (result >> 1)

    shift = 0; result = 0
    do {
      byte = encoded.charCodeAt(index++) - 63
      result |= (byte & 0x1f) << shift
      shift += 5
    } while (byte >= 0x20)
    lng += (result & 1) ? ~(result >> 1) : (result >> 1)

    coords.push([lng / factor, lat / factor]) // [lng, lat] to match OSRM format
  }
  return coords
}

// Map Valhalla maneuver type integers to OSRM-compatible type/modifier strings
const mapValhallaManeuver = (maneuver) => {
  const typeMap = {
    0: { type: 'depart', modifier: 'straight' },
    1: { type: 'depart', modifier: 'straight' },
    2: { type: 'depart', modifier: 'right' },
    3: { type: 'depart', modifier: 'left' },
    4: { type: 'arrive', modifier: 'straight' },
    5: { type: 'arrive', modifier: 'right' },
    6: { type: 'arrive', modifier: 'left' },
    7: { type: 'continue', modifier: 'straight' },
    8: { type: 'continue', modifier: 'straight' },
    9: { type: 'turn', modifier: 'slight right' },
    10: { type: 'turn', modifier: 'right' },
    11: { type: 'turn', modifier: 'sharp right' },
    12: { type: 'turn', modifier: 'uturn' },
    13: { type: 'turn', modifier: 'sharp left' },
    14: { type: 'turn', modifier: 'left' },
    15: { type: 'turn', modifier: 'slight left' },
    16: { type: 'continue', modifier: 'straight' },
    17: { type: 'end of road', modifier: 'right' },
    18: { type: 'end of road', modifier: 'left' },
    19: { type: 'continue', modifier: 'straight' },
    20: { type: 'continue', modifier: 'straight' },
    21: { type: 'continue', modifier: 'straight' },
    22: { type: 'continue', modifier: 'straight' },
    23: { type: 'continue', modifier: 'straight' },
    24: { type: 'merge', modifier: 'straight' },
    25: { type: 'roundabout', modifier: 'straight' },
    26: { type: 'roundabout', modifier: 'straight' },
    27: { type: 'roundabout', modifier: 'straight' },
    28: { type: 'fork', modifier: 'straight' },
    29: { type: 'fork', modifier: 'slight right' },
    30: { type: 'fork', modifier: 'slight left' },
    37: { type: 'merge', modifier: 'slight right' },
    38: { type: 'merge', modifier: 'slight left' },
  }

  const mapped = typeMap[maneuver.type] || { type: 'continue', modifier: 'straight' }

  return {
    type: mapped.type,
    modifier: mapped.modifier,
    location: [maneuver.begin_shape_index !== undefined ? null : null], // placeholder, set below
    bearing_after: maneuver.begin_heading || 0,
  }
}

export const getRouteWithSteps = async (source, dest) => {
  const url = import.meta.env.VITE_VALHALLA_API

  const body = {
    locations: [
      { lat: source.lat, lon: source.lng },
      { lat: dest.lat, lon: dest.lng }
    ],
    costing: 'pedestrian',
    directions_options: { units: 'meters' },
    language: 'en-US'
  }

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })
    const data = await response.json()

    if (data.trip && data.trip.legs && data.trip.legs[0]) {
      const leg = data.trip.legs[0]
      const allCoords = decodePolyline(leg.shape)
      const snappedStart = allCoords[0] // [lng, lat]

      const steps = extractValhallaSteps(leg, allCoords)

      return {
        distance: leg.summary.length * 1000, // Valhalla returns km → convert to meters
        duration: leg.summary.time,
        coordinates: allCoords,
        steps,
        snappedStart: { lng: snappedStart[0], lat: snappedStart[1] }
      }
    }

    console.error('Valhalla: no route found', data)
    return null
  } catch (error) {
    console.error('Valhalla routing error:', error)
    return null
  }
}

const extractValhallaSteps = (leg, allCoords) => {
  const steps = []

  if (!leg.maneuvers) return steps

  leg.maneuvers.forEach((maneuver, idx) => {
    const beginIdx = maneuver.begin_shape_index
    const endIdx = maneuver.end_shape_index

    // Slice coordinates for this step
    const stepCoords = allCoords.slice(beginIdx, endIdx + 1)
    const startCoord = allCoords[beginIdx] // [lng, lat]

    const mapped = mapValhallaManeuver(maneuver)

    const osrmManeuver = {
      type: mapped.type,
      modifier: mapped.modifier,
      location: startCoord, // [lng, lat]
      bearing_after: maneuver.begin_heading || 0,
    }

    const direction = getDirectionFromManeuver(osrmManeuver)
    const instruction = maneuver.instruction || getInstructionText(osrmManeuver, maneuver.street_names?.[0] || '')

    steps.push({
      id: `0-${idx}`,
      distance: (maneuver.length || 0) * 1000, // km → meters
      duration: maneuver.time || 0,
      instruction,
      direction,
      coordinates: stepCoords,
      bearing: maneuver.begin_heading || 0,
      maneuver: osrmManeuver,
      name: maneuver.street_names?.[0] || '',
      driving_side: 'right',
      mode: 'walking'
    })
  })

  return steps
}
