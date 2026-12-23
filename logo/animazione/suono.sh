# Genera la traccia e la normalizza a -14 LUFS (due passaggi).
set -e
node genera-suoni.mjs grezzo.wav
m=$(ffmpeg -hide_banner -i grezzo.wav -af loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json -f null - 2>&1)
v() { echo "$m" | sed -n "s/.*\"$1\" : \"\(.*\)\".*/\1/p"; }
ffmpeg -v error -y -i grezzo.wav -af "loudnorm=I=-14:TP=-1.5:LRA=11:measured_I=$(v input_i):measured_TP=$(v input_tp):measured_LRA=$(v input_lra):measured_thresh=$(v input_thresh):offset=$(v target_offset):linear=true" -ar 48000 public/suono.wav
rm grezzo.wav
ffmpeg -hide_banner -i public/suono.wav -af ebur128=peak=true -f null - 2>&1 | grep -E '^ +(I|Peak):'
