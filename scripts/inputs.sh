SOURCE_REPO=MedPassVN/medpass-service
COMMIT_SHA=$(jq -r '.inputs.commit_sha // ""' "$GITHUB_EVENT_PATH")
PR_NUMBER=$(jq -r '.inputs.pr_number // ""' "$GITHUB_EVENT_PATH")
LOG_DIR="$RUNNER_TEMP/ci-logs"
RUN_URL="$GITHUB_SERVER_URL/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID"
export SOURCE_REPO COMMIT_SHA PR_NUMBER LOG_DIR RUN_URL
