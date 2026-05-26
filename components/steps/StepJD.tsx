import type { RequirementProfile } from "@/lib/types"

const DEMO_SKILLS = ["Python", "Distributed Systems", "System Design", "5+ Years Experience", "Big Tech Background Preferred"]

interface Props {
  profile?: RequirementProfile
  isLoading?: boolean
}

export default function StepJD({ profile, isLoading }: Props) {
  const skills = profile
    ? [
        ...(profile.hard_skills ?? []),
        ...(profile.soft_skills ?? []),
        ...(profile.years_experience ? [`${profile.years_experience}+ years experience`] : []),
        ...(profile.education ? [profile.education] : []),
      ]
    : DEMO_SKILLS

  return (
    <div className="p-6 flex flex-col gap-4">
      <p className="text-xs text-slate-500 dark:text-slate-400">
        {isLoading
          ? "Extracting key requirements from the job description..."
          : profile
          ? `Found ${profile.hard_skills?.length ?? 0} technical and ${profile.soft_skills?.length ?? 0} interpersonal skills — weights reflect emphasis and position in the original JD`
          : "Identified core skills from the job description"}
      </p>
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-4">
        <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 mb-3">
          {profile?.role ?? "Identified Core Skills"}
        </p>
        <div className="flex flex-wrap gap-2">
          {skills.map((tag, index) => (
            <span key={`${tag}-${index}`} className="bg-[#D4BEE4] dark:bg-indigo-900/30 text-[#3B1E54] dark:text-indigo-400 border border-[#9B7EBD]/40 dark:border-indigo-800 text-xs rounded-full px-3 py-0.5">
              {tag}
            </span>
          ))}
        </div>
      </div>
      {profile?.skill_weights && Object.keys(profile.skill_weights).length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-4">
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 mb-3">Skill Weight Review</p>
          <div className="flex flex-col gap-2">
            {Object.entries(profile.skill_weights).sort(([, a], [, b]) => b - a).map(([skill, weight]) => (
              <div key={skill} className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <span className="w-32 shrink-0 truncate">{skill}</span>
                <div className="flex-1 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#9B7EBD]"
                    style={{ width: `${Math.round(weight * 100)}%` }}
                  />
                </div>
                <span className="w-8 text-right text-slate-400 dark:text-slate-500 shrink-0">{Math.round(weight * 100)}%</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
