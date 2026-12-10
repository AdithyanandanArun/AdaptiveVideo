# Workout-recognition dataset research

The catalog below summarizes the available labels, downloads, and license terms. Download manifests and clips used for the local smoke test are kept outside the repository. Do not commit source videos or generated landmarks unless the dataset license permits redistribution.

## Recommended sources

| Dataset | Useful labels | Strengths | Caveats / license |
| --- | --- | --- | --- |
| [PushUpBench](https://huggingface.co/datasets/anonymousatom/pushupbench) | 227 clips with action name, acceptable rep-count values, and fuzzy/compound flags; includes squat, push-up, lunge, jumping-jack and plank variants | Small individual MP4s download directly; useful for fast end-to-end recognition and rep-count checks | HF card lists CC BY 4.0. Rep counts are clip-level, not phase timestamps; some clips have picture-in-picture or compound actions. |
| [CFRep](https://github.com/lc-leonardo/CFRep) | 64 videos with frame-indexed `rep` / `no-rep` spans and ground-truth counts; squat, deadlift and double-unders | Best directly downloadable phase-level rep data found; pose JSON accompanies each video | About 2.47 GB. No license file found, so restrict to internal research until clarified; only squat overlaps target classes. |
| [Penn Action](https://huggingface.co/datasets/dronefreak/Penn-Action) | 2,326 action clips; squat, push-up and jumping-jack classes; front/left/right/back view and 13-joint frame-level 2D poses | Good viewpoint/classification test set, including pose without decoding video | No repetition labels; academic distribution terms, so check original terms before redistributing media or derived data. |
| [MM-Fit](https://github.com/BarbarosTM/MM-Fit) | 21 continuous workout sessions; activity intervals, prescribed 3×10 sets, 2D/3D pose and inertial-sensor data; includes squat, push-up, lunge, jumping jack and rest | Best multimodal pose/sensor source for temporal exercise classification | Public bundle has no verified cycle-level rep timestamps. Pose/sensor bundle is about 1.74 GB; RGB sessions total about 39 GB. CC BY 4.0. |
| [REHAB24-6](https://zenodo.org/records/13305826) | 65 multi-view recordings, 1,072 repetitions with start/end frames and correctness, 2D/3D joints; squat, lunge and elevated push-up | Best openly downloadable source found here for true repetition-boundary scoring | About 5.67 GB; CC BY-NC 4.0, so non-commercial use only. |
| [UCF101](https://www.crcv.ucf.edu/research/data-sets/ucf101/) | 13,320 action clips, including bodyweight squat, push-up, lunge and jumping-jack classes | Direct class-labelled video with broad in-the-wild variation | About 6.93 GB; class labels only, no rep boundaries; academic/source-video terms apply. |
| [34data/workout-vids](https://huggingface.co/datasets/34data/workout-vids) | 652 clips / 22 classes; 29 squat, 56 push-up and 7 plank clips among others | Adds some extra plank positives and direct downloadable clips | About 4.9 GB; folder labels only, no rep counts; license is unclear. |
| [Fitness-AQA](https://github.com/ParitoshParmar/Fitness-AQA) | Single-rep back-squat form/quality clips and labels | Useful for form/quality checks | Videos are approval-gated; non-commercial terms. |
| [Kaggle exercise-detection angles](https://www.kaggle.com/datasets/mrigaankjaswal/exercise-detection-dataset) | MediaPipe-derived angle rows for squat, push-up and jumping jack | Small CSV for testing feature-level classifiers | No raw video or camera views; license/redistribution needs checking. “AIGym” itself is not a dataset. |
| [QEVD-FIT-COACH benchmark](https://huggingface.co/datasets/Voxel51/qualcomm-exercise-video-dataset-benchmark) | 74 long sessions with frame-aligned transition and coaching annotations | Real continuous sessions and useful exercise transition data | Qualcomm research license. The mirrored files inspected here render sideways without rotation metadata. High-confidence clip-level orientation normalization is now implemented, but interval-level results still underperform; this is not a passing benchmark. |
| [RepCount](https://huggingface.co/datasets/lmms-lab-eval/repcount) / [RepCountA Lance mirror](https://huggingface.co/datasets/lmms-lab-eval/repcounta-lance) | About 1,040 in-the-wild videos with action type, rep counts and cycle intervals | Strong rep-count ground truth | The small HF `repcount` repo is metadata only. Raw official video access is restricted; the Lance mirror is multi-GB and has academic terms. |
| [Countix](https://github.com/google-research-datasets/countix) | Repetition counts for in-the-wild repetitive actions | Useful count benchmark and diverse camera conditions | Official package is annotations/YouTube IDs; some mirrors package videos in multi-GB archives. |

For a practical first pass, use PushUpBench for quick clip-level tests and Penn Action for viewpoint coverage on squat/push-up/jacks. CFRep is the strongest accessible phase-label set for an internal squat experiment, but its license is unclear; REHAB24-6 is the clearer licensed choice for rep-boundary scoring if non-commercial terms are acceptable. RepCount offers broader per-rep timing only if access is granted. MM-Fit is useful for pose/sensor and set-level evaluation, but do not treat prescribed set counts as per-cycle timestamps. Keep subjects and source videos disjoint between tuning and final evaluation.

**Annotation distinction:** CFRep marks individual `rep` / `no-rep` spans; RepCount records individual cycle locations but its original video access is gated. Countix has an action class, total count, Kinetics crop bounds and a repeated-action active interval—not individual cycle boundaries. PushUpBench has acceptable clip-level counts, and MM-Fit has set/activity-level counts, so neither should be scored with per-cycle boundary metrics.

## Local diagnostic run

A 13-clip subset of PushUpBench was downloaded outside the repo and run through the full browser pose-analysis path. It is a smoke test, not a statistically independent accuracy estimate:

- Dominant exercise agreed with the clip label on **13/13** selected clips.
- Mean per-clip frame agreement was **0.819** across the selected clips. The drop-squat clip with a picture-in-picture demonstrator accounts for most of the decline from the previous pass (0.839).
- Jumping jacks: **34/35** reps on each of two clips.
- Ordinary PushUpBench squats: **15/15**, **12/12**, and **15/15**. The selected drop-squat clip contains a small picture-in-picture demonstrator, and its clip-level count is not a clean count for the full-size person tracked by the analyzer.
- Reverse lunges: **48/50**. The remaining label flicker and two missed reps are unresolved.
- Push-up variants: the toe-tap combination remains overcounted, box push-ups are undercounted, and the knee push-up clip measures **12/12**.
- Planks: dominant label matched on both selected clips; per-frame agreement was lower on high plank (**0.65**) than elbow plank (**0.88**).

The phase-labelled CFRep subset adds six squat clips across diagonal/front/side views: dominant action **6/6**, mean per-clip frame agreement **0.956**, rep-event F1 **0.90** at interval IoU ≥0.25, and count MAE **1.83** reps. Most remaining errors are extra counted cycles inside annotated `no-rep` spans. CFRep has no published data license; these clips and pose JSONs are local-only and are not included in this repo.

The result exposes remaining work: broad subject/viewpoint coverage, multi-person or picture-in-picture framing, and rep counts on lunge / push-up variants need a larger subject-disjoint evaluation before claiming general accuracy. QEVD's sideways videos are orientation-normalized when the clip supplies enough strong poses, but its results remain a known failure case.

On five selected QEVD sessions, the interval smoke test's dominant labels were **3/4 jumping-jack**, **2/3 squat**, **0/2 push-up**, **0/2 lunge**, and **0/1 plank**. The classifier promoted **1/21** `other` intervals to a supported exercise, down from **5/21** before the new raised-foot checks. These intervals are derived from coaching transitions, and can include setup or recovery footage.

On five fresh Penn Action clips, three squats and one side-view push-up were recognized. The tight front-view push-up was left unidentified because MediaPipe did not return usable landmarks. Clips chosen for tuning and these small diagnostic samples do not establish general accuracy.

No dataset media is included in this repository.
