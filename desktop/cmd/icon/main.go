package main

import (
	"bytes"
	"encoding/binary"
	"log"
	"os"
	"path/filepath"

	"github.com/SilkageNet/codex-switch/desktop/internal/branding"
)

func main() {
	if len(os.Args) != 2 {
		log.Fatal("usage: icon <output-directory>")
	}
	root := os.Args[1]
	write(filepath.Join(root, "Mark.png"), branding.PNG(96, true))
	var ico bytes.Buffer
	png := branding.PNG(256, false)
	for _, value := range []any{uint16(0), uint16(1), uint16(1), uint32(0), uint16(1), uint16(32), uint32(len(png)), uint32(22)} {
		if err := binary.Write(&ico, binary.LittleEndian, value); err != nil {
			log.Fatal(err)
		}
	}
	ico.Write(png)
	write(filepath.Join(root, "App.ico"), ico.Bytes())
	var icns bytes.Buffer
	for _, entry := range []struct {
		name string
		size int
	}{{"icp5", 32}, {"ic07", 128}, {"ic08", 256}, {"ic09", 512}} {
		png := branding.PNG(entry.size, false)
		icns.WriteString(entry.name)
		icns.Write(binary.BigEndian.AppendUint32(nil, uint32(len(png)+8)))
		icns.Write(png)
	}
	output := binary.BigEndian.AppendUint32([]byte("icns"), uint32(icns.Len()+8))
	write(filepath.Join(root, "App.icns"), append(output, icns.Bytes()...))
}

func write(path string, data []byte) {
	if err := os.WriteFile(path, data, 0o644); err != nil {
		log.Fatal(err)
	}
}
