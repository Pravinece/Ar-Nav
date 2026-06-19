export const GeoCodeVService = async (placeName) => {
    const url = `${import.meta.env.VITE_GEOCODING_API}search?text=${encodeURIComponent(placeName)}&limit=1&apiKey=${import.meta.env.VITE_GEOCODING_API_KEY}`

    try {
      const response = await fetch(url)
      const data = await response.json()
      
      if (data.features && data.features[0]) {
        const feature = data.features[0]
        const coords = { lat: feature.geometry.coordinates[1], lng: feature.geometry.coordinates[0] }
        const name = feature.properties.formatted || feature.properties.name
        return { name, coords, error: null }
      } else {
        return { name: null, coords: null, error: 'GeoCode 3 failed' }
      }
    } catch (error) {
      console.error('Geocoding error:', error)
      return { name: null, coords: null, error: 'GeoCode 3 failed' }
    }
}