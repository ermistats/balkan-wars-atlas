#!/bin/sh
# bake_fixall.sh (3.22): check every baked set (tools/bake_check.py), re-shoot the flagged shots and patch them in, until
# nothing is flagged (at most 3 rounds; what is left after that is mostly names that sit differently one level up).
# A square is replaced only by a better one (bake_patch.py --vs). The retakes run in small batches (about 3 shots), a fresh Chrome
# for each: a Chrome that has taken many shots in a row starts to leave the wider map undrawn.
# Run from the project folder with serve.py running.
SC=tiles_dig_check; mkdir -p $SC
RECT=3095,1015,12950,11800
check(){  # $1 squares dir, $2 coarse dir, $3 "L:CL ..."
  echo '[]' > $SC/all.json
  for p in $3; do L=${p%%:*}; CL=${p##*:}
    python tools/bake_check.py $1 - $2 $CL $L > /dev/null 2>&1
    python -c "import json; a=json.load(open('$SC/all.json')); a+=json.load(open('$1/suspects.json')); json.dump(a,open('$SC/all.json','w'))"
    rm -f $1/suspects.json
  done
  python -c "import json; print(len(json.load(open('$SC/all.json'))))"
}
fix(){  # $1 squares root, $2 focus, $3 levels "L:CL ...", $4 extra bake flags, $5 deep|'', $6 coarse dir (deep)
  if [ "$5" = deep ]; then sq=$1; co=$6; else sq=$1/$2; co=$1/$2; fi
  for round in 1 2 3; do
    n=$(check $sq $co "$3")
    echo "$1 $2 round $round: $n flagged"
    [ "$n" = 0 ] && return
    parts=$(( (n + 2) / 3 ))
    k=0; while [ $k -lt $parts ]; do
      if [ "$5" = deep ]; then
        node tools/bake.mjs --focus main --rect $RECT --levels 0,-1 --only $SC/all.json --part $k/$parts --shots tiles_dig_shots_fix --noslice $4 > /dev/null 2>&1
        python tools/bake_patch.py tiles_dig_shots_fix $1 deep --vs $6 1
      else
        node tools/bake.mjs --focus $2 --levels 1,2,3,4 --only $SC/all.json --part $k/$parts --shots tiles_dig_shots_fix --noslice $4 > /dev/null 2>&1
        python tools/bake_patch.py tiles_dig_shots_fix $1 --vs - +1
      fi
      rm -rf tiles_dig_shots_fix; k=$((k + 1))
    done
  done
  echo "$1 $2 after: $(check $sq $co "$3") flagged"
}
for F in main all; do fix tiles_dig $F "1:2 2:3 3:4 4:5" "" ""; done
for F in main all; do fix tiles_dig_plain $F "1:2 2:3 3:4 4:5" "--plain" ""; done
fix tiles_dig_deep main "0:1 -1:1" "" deep tiles_dig/main
fix tiles_dig_plain_deep main "0:1 -1:1" "--plain" deep tiles_dig_plain/main
rm -rf $SC tiles_dig_shots_fix
