package branding

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
	"math"
)

func PNG(size int, template bool) []byte {
	return rasterPNG(size, func(x, y float64) color.NRGBA { return sample(x, y, template) })
}

// QuotaPNG shows the percentage as a ring on trays that only accept an icon.
func QuotaPNG(remaining int) []byte {
	return rasterPNG(32, func(x, y float64) color.NRGBA {
		x, y = x-.5, y-.5
		radius := math.Hypot(x, y)
		amber := color.NRGBA{R: 229, G: 166, B: 63, A: 255}
		if mark(.5+x*1.55, .5+y*1.55) {
			return color.NRGBA{R: 222, G: 234, B: 252, A: 255}
		}
		if radius > .45 || radius < .26 {
			return color.NRGBA{}
		}
		filled := color.NRGBA{R: 115, G: 157, B: 215, A: 255}
		track := color.NRGBA{R: 111, G: 123, B: 141, A: 255}
		if remaining <= 30 {
			filled = amber
		}
		angle := math.Mod(math.Atan2(x, -y)+2*math.Pi, 2*math.Pi)
		if angle < 2*math.Pi*float64(remaining)/100 {
			return filled
		}
		return track
	})
}

func rasterPNG(size int, read func(float64, float64) color.NRGBA) []byte {
	icon := image.NewNRGBA(image.Rect(0, 0, size, size))
	for y := 0; y < size; y++ {
		for x := 0; x < size; x++ {
			var r, g, b, a int
			for sy := 0; sy < 3; sy++ {
				for sx := 0; sx < 3; sx++ {
					pixel := read((float64(x)+(float64(sx)+.5)/3)/float64(size), (float64(y)+(float64(sy)+.5)/3)/float64(size))
					if pixel.A > 0 {
						r += int(pixel.R)
						g += int(pixel.G)
						b += int(pixel.B)
						a++
					}
				}
			}
			if a > 0 {
				icon.SetNRGBA(x, y, color.NRGBA{R: uint8(r / a), G: uint8(g / a), B: uint8(b / a), A: uint8(a * 255 / 9)})
			}
		}
	}
	var result bytes.Buffer
	_ = png.Encode(&result, icon)
	return result.Bytes()
}

func sample(x, y float64, template bool) color.NRGBA {
	if template {
		x, y = .5+(x-.5)*.83, .5+(y-.5)*.83
	}
	if mark(x, y) {
		return color.NRGBA{R: 242, G: 247, B: 255, A: 255}
	}
	if template || math.Hypot(max(0, math.Abs(x-.5)-.25), max(0, math.Abs(y-.5)-.25)) > .20 {
		return color.NRGBA{}
	}
	return color.NRGBA{R: 32, G: 43, B: 61, A: 255}
}

// Two curved tracks with a consistent gap remain legible at menu-bar sizes.
func mark(x, y float64) bool {
	if y > .5 {
		x, y = 1-x, 1-y
	}
	return stroke(x, y, .31, .45, .345, .39) ||
		stroke(x, y, .345, .39, .397, .35) ||
		stroke(x, y, .397, .35, .46, .34) ||
		stroke(x, y, .46, .34, .775, .34)
}

func stroke(x, y, ax, ay, bx, by float64) bool {
	dx, dy := bx-ax, by-ay
	fraction := min(1, max(0, ((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy)))
	return math.Hypot(x-ax-fraction*dx, y-ay-fraction*dy) < .048
}
