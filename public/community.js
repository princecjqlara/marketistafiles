const reactions = [['like','👍','Like'], ['love','😍','Love'], ['wow','😮','Wow']]
const ratingFaces = ['😞','🙁','😐','🙂','😍']
const dateFormat = new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'})

function renderEntries(list, entries, emptyText) {
  list.replaceChildren()
  if (!entries.length) {
    const empty = document.createElement('li')
    empty.textContent = emptyText
    list.append(empty)
  }
  for (const entry of entries) {
    const item = document.createElement('li')
    const author = document.createElement('strong')
    author.textContent = entry.name
    item.append(author)
    if (entry.stars != null) {
      const stars = document.createElement('span')
      stars.className = 'posted-rating'
      stars.textContent = ratingFaces[entry.stars-1] + ' ' + entry.stars + '/5 ★'
      item.append(stars)
    }
    const date = new Date(entry.createdAt)
    if (entry.createdAt && Number.isFinite(date.getTime())) {
      const when = document.createElement('time')
      when.dateTime = date.toISOString()
      when.textContent = dateFormat.format(date)
      item.append(when)
    }
    if (entry.text) {
      const message = document.createElement('p')
      message.textContent = entry.text
      item.append(message)
    }
    list.append(item)
  }
}

export function openCommunity({lesson,title,name,openModal,request,isCurrent}) {
  openModal('Comments &amp; reviews', `<div id="community-panel">
    <p class="discussion-context"></p>
    <p role="status" aria-live="polite">Loading discussion…</p>
    <button class="discussion-retry secondary" hidden>Retry</button>
    <fieldset class="discussion-fields" disabled>
      <legend class="sr-only">Discussion</legend>
      <div role="group" aria-label="Reaction" class="reaction-options">
        ${reactions.map(([value,emoji,label])=>`<button type="button" data-reaction="${value}" aria-pressed="false"><span aria-hidden="true">${emoji}</span> ${label} <b>0</b></button>`).join('')}
      </div>
      <p class="posting-as"></p>
      <section><h3>Comments</h3>
        <form class="comment-form">
          <label>Add a comment<textarea name="text" maxlength="1000" required></textarea></label>
          <button class="secondary" type="submit">Post comment</button>
        </form>
        <ul class="comment-list"></ul>
      </section>
      <section><h3>Reviews</h3>
        <form class="review-form">
          <label>Your rating<select name="stars" required>
            <option value="">Choose a rating</option>
            ${ratingFaces.map((face,i)=>`<option value="${i+1}">${face} ${i+1} ${i===0?'star':'stars'}</option>`).join('')}
          </select></label>
          <label>Your review (optional)<textarea name="text" maxlength="1000"></textarea></label>
          <button class="secondary" type="submit">Post review</button>
        </form>
        <ul class="review-list"></ul>
      </section>
    </fieldset>
  </div>`)
  const panel = document.querySelector('#community-panel')
  const find = selector => panel.querySelector(selector)
  const fields = find('fieldset')
  const status = find('[role=status]')
  const retry = find('.discussion-retry')
  const comment = find('.comment-form'), review = find('.review-form')
  let feed
  const current = () => panel.isConnected && isCurrent()
  find('.discussion-context').textContent = title
  find('.posting-as').textContent = 'Your posts appear to classmates under the name ' + name + '.'

  async function load(message = '', syncReview = false) {
    fields.disabled = retry.hidden = true
    try {
      const next = await request('/api/community/feed',{lesson})
      if (!current()) return
      feed = next
      for (const button of panel.querySelectorAll('[data-reaction]')) {
        const key = button.dataset.reaction
        button.setAttribute('aria-pressed',String(feed.myReaction === key))
        button.querySelector('b').textContent = feed.reactions[key] || 0
      }
      renderEntries(find('.comment-list'),feed.comments,'No comments yet.')
      renderEntries(find('.review-list'),feed.reviews,'No reviews yet.')
      if (syncReview) {
        review.elements.stars.value = feed.myReview?.stars ?? ''
        review.elements.text.value = feed.myReview?.text ?? ''
      }
      review.querySelector('button').textContent = feed.myReview ? 'Update review' : 'Post review'
      status.textContent = message
      fields.disabled = false
    } catch {
      if (!current()) return
      status.textContent = [message,'Couldn’t load the discussion.'].filter(Boolean).join(' ')
      retry.hidden = false
    }
  }

  async function submit(op, data, message) {
    if (fields.disabled || !current()) return
    fields.disabled = true
    status.textContent = 'Saving…'
    try {
      await request('/api/community/'+op,{lesson,...data})
    } catch (err) {
      if (current()) {
        status.textContent = err.message
        fields.disabled = false
      }
      return
    }
    if (!current()) return
    if (op === 'comment') comment.reset()
    await load(message,op === 'review')
  }
  retry.onclick = () => load('',!feed)
  for (const button of panel.querySelectorAll('[data-reaction]')) {
    button.onclick = () => {
      const reaction = feed.myReaction === button.dataset.reaction ? null : button.dataset.reaction
      return submit('react',{reaction},reaction ? 'Reaction saved.' : 'Reaction removed.')
    }
  }
  comment.onsubmit = event => {
    event.preventDefault()
    const text = comment.elements.text.value.trim()
    if (!text) { status.textContent = 'Enter a comment first.'; return }
    submit('comment',{text},'Comment posted.')
  }
  review.onsubmit = event => {
    event.preventDefault()
    submit('review',{stars:Number(review.elements.stars.value),text:review.elements.text.value.trim()},'Review saved.')
  }
  return load('',true)
}
